import { today } from "@handijitcom/date";
import type { ReservationView } from "@handijitcom/engine-restaurant";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { click, fill, openProgram, takeBack } from "../support/screen";
import { shop } from "../support/shop";
import type { Shop } from "../support/shop";

const inDialog = async () => within(await screen.findByRole("dialog"));
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await (await inDialog()).findByRole("button", { name }));
};
const submit = async (name: string): Promise<void> => {
  await press(name);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};
const choose = async (box: string | RegExp, option: string) => {
  fireEvent.click(await screen.findByRole("combobox", { name: box }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const tab = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("tab", { name: new RegExp(name) }));
};
const item = async (menu: string | RegExp, name: string): Promise<void> => {
  await click(menu);
  fireEvent.click(await screen.findByRole("menuitem", { name }));
};
const all = (place: Shop): readonly ReservationView[] =>
  place.call<{ rows: readonly ReservationView[] }>("reservations.list", {})
    .rows;
/** A place whose clock stands at an hour of the day the test runs on. */
const evening = (hour: string): Shop => {
  const place = shop({ at: `${today()}T${hour}` });
  place.product("Kebap", 40_000);
  place.table("Masa 1");
  place.table("Masa 2");
  place.customer("Demir Ailesi");
  return place;
};
const book = (place: Shop, time: string, tables: readonly string[] = []) =>
  place.call<ReservationView>("reservations.book", {
    contactId: place.rows("party.contact")[0]?.id,
    startsAt: `${today()}T${time}`,
    minutes: 120,
    guests: 4,
    tables,
  });

afterEach(() => {
  vi.useRealTimers();
});

it.each([
  ["10:00", "20:00"],
  ["21:00", ""],
])("at %s a new one starts with the hour '%s'", async (now, hour) => {
  vi.useFakeTimers({
    now: new Date(`2026-12-22T${now}:00+03:00`),
    toFake: ["Date"],
  });
  await openProgram("Rezervasyonlar", { venue: evening(now) });
  await click("Yeni rezervasyon");
  expect(await screen.findByLabelText(/^Saat/)).toHaveProperty("value", hour);
});

it("keeps two tables for the evening, confirms them and seats the guests", async () => {
  const place = evening("19:40");
  await openProgram("Rezervasyonlar", { venue: place });
  await click("Yeni rezervasyon");
  await choose(/^Müşteri/, "Demir Ailesi");
  fireEvent.change(await screen.findByLabelText(/^Saat/), {
    target: { value: "20:00" },
  });
  await fill(/^Kişi/, "6");
  await press(/^Masa 1/);
  await press(/^Masa 2/);
  await submit("Kaydet");
  await screen.findByText("Masa 1, Masa 2");
  expect(all(place)).toMatchObject([
    { startsAt: `${today()}T20:00`, guests: 6, minutes: 120 },
  ]);
  await item("İşlemler: Demir Ailesi", "Teyit edildi");
  await takeBack("Teyit edildi.");
  await screen.findByText("Bekleniyor");
  await item("İşlemler: Demir Ailesi", "Mesaj yaz");
  await screen.findByDisplayValue(/20:00/);
  await press("Vazgeç");
  await click("Günü yazdır");
  await screen.findByRole("heading", { name: /^Rezervasyon listesi/ });
});

it("shows it on the table, and opens the table for its guests", async () => {
  const place = evening("19:40");
  const [table] = place.rows("floor.table");
  book(place, "20:00", [table?.id as string]);
  await openProgram("Masalar", { venue: place });
  await click(/^Masa 1.*Rezerve 20:00/);
  await screen.findByText(/20:00 için rezerve: Demir Ailesi, 4 kişi/);
  await click("Geldiler, masayı aç");
  await screen.findByText(/4 kişi · Demir Ailesi/);
  expect(all(place)[0]?.status).toBe("seated");
});

it("seats, changes and closes them from the list", async () => {
  const place = evening("20:30");
  book(place, "20:00");
  book(place, "21:00");
  await openProgram("Rezervasyonlar", { venue: place });
  const [first] = await screen.findAllByRole("button", {
    name: "İşlemler: Demir Ailesi",
  });
  fireEvent.click(first as HTMLElement);
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Geldiler, masayı aç" })
  );
  await press(/^Masa 2/);
  await submit("Oturt");
  await screen.findByText("Oturdu");
  await tab("Liste");
  await item("İşlemler: Demir Ailesi", "Düzenle");
  await fill(/^Kişi/, "8");
  await submit("Kaydet");
  await waitFor(() =>
    expect(all(place).map(({ guests }) => guests)).toContain(8)
  );
  await item("İşlemler: Demir Ailesi", "İptal et");
  await screen.findByText("İptal");
  await choose("Durum", "Gelmedi");
  await waitFor(() => expect(screen.queryByText("Demir Ailesi")).toBeNull());
  await tab("Kurallar");
  await fill(/kaç dakika sürer/, "90");
  await click("Kaydet");
  await screen.findByText(/kaydedildi/i);
});

it("marks whom to call, on the day's list and in Bugün", async () => {
  const place = evening("10:00");
  book(place, "20:00");
  place.at(`${today()}T18:00`);
  place.call("reservations.calls.scan", {});
  await openProgram("Bugün", { venue: place });
  await screen.findByText("Aranacak");
  fireEvent.click(await screen.findByText("Demir Ailesi"));
  await screen.findByRole("button", { name: "İşlemler: Demir Ailesi" });
  await screen.findByText("Aranacak");
  await item("İşlemler: Demir Ailesi", "Arandı");
  await waitFor(() => expect(screen.queryByText("Aranacak")).toBeNull());
  await takeBack("Arandı olarak yazıldı.");
  await screen.findByText("Aranacak");
});
