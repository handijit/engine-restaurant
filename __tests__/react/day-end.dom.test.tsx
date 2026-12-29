import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { DayEndRow, OrderView } from "@handijitcom/engine-restaurant";
import { expect, it, vi } from "vitest";

import { openVenue } from "../support/restaurant";
import type { Venue } from "../support/restaurant";
import { click, fill, openProgram } from "../support/screen";

const tab = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("tab", { name: new RegExp(name) }));
};
const order = (venue: Venue, price: number): OrderView =>
  venue.call<{ order: OrderView }>("orders.line.add", {
    order: null,
    open: { kind: "counter" },
    line: { product: venue.product(`Yemek ${String(price)}`, price).id },
  }).order;
const pay = (venue: Venue, { due, id }: OrderView, kind = "cash"): void => {
  const tender = venue
    .call<readonly { id: string; kind: string }[]>("treasury.tenders")
    .find((each) => each.kind === kind);
  venue.call("billing.pay", {
    order: id,
    payments: [{ tender: tender?.id, amount: due }],
  });
};

it("closes the day after what is in its way is done, and prints its paper", async () => {
  const venue = openVenue();
  pay(venue, order(venue, 30_000));
  pay(venue, order(venue, 10_000), "card");
  const left = order(venue, 5_000);
  const till = vi.fn(() => ({ hasPrinter: true, error: null }));
  await openProgram("Kasa", { venue, till });
  await tab("Gün sonu");
  await screen.findByText("Henüz kapanmış gün yok.");
  await click("Gün sonu yap");
  await screen.findByText(/1 açık adisyon var/);
  // The button beside it goes where it is done.
  await click("Göster");
  await screen.findByRole("tab", { name: /Adisyonlar/, selected: true });
  pay(venue, left);
  await tab("Gün sonu");
  await click("Gün sonu yap");
  await fill(/Sayılan/, "349,00");
  await fill(/Kart/, "100,00");
  await fill(/^Fark nedeni/, "Para üstü");
  await click("Kasayı kapat");
  await waitFor(() =>
    expect(
      venue.call<{ rows: DayEndRow[] }>("treasury.session.list", {}).rows
    ).toMatchObject([
      { tills: [{ difference: -100 }], sales: 45_000, note: "Para üstü" },
    ])
  );
  await click("Tutanağı yazdır");
  await waitFor(() =>
    expect(till).toHaveBeenCalledWith("cash-close", expect.any(String))
  );
  await screen.findByText("Eksik 1,00 TL");
  await click("Tutanağı yazdır: 22.12.2026");
  await waitFor(() => expect(till).toHaveBeenCalledTimes(2));
  await click("Gün sonu yap");
  await screen.findByText("Kapatılacak gün yok.");
  await click("Geçmiş gün sonları");
  await screen.findByRole("table", { name: "Kapanan günler" });
});

it("counts a second till with the first and names what each was off by", async () => {
  const venue = openVenue();
  pay(venue, order(venue, 30_000));
  venue
    .engine()
    .services.treasury.createAccount({ kind: "cash", name: "Bar kasası" });
  await openProgram("Kasa", { venue });
  await tab("Gün sonu");
  await click("Gün sonu yap");
  // The tills stand one under another, each field with its till's name.
  await screen.findByRole("group", { name: "Bar kasası" });
  await fill(/^Sayılan.*· Kasa/, "299,00");
  await fill(/^Sayılan.*· Bar kasası/, "5,00");
  for (const why of await screen.findAllByRole("textbox", {
    name: /^Fark nedeni/,
  }))
    fireEvent.change(why, { target: { value: "Sayım" } });
  await click("Kasayı kapat");
  await screen.findByText("Kasa: Eksik 1,00 TL, Bar kasası: Fazla 5,00 TL");
});

it("writes what the card's company paid into the bank", async () => {
  const venue = openVenue();
  pay(venue, order(venue, 20_000), "card");
  venue.at("2026-12-23T12:00");
  pay(venue, order(venue, 10_000), "card");
  await openProgram("Kasa", { venue });
  await tab("Kart alacakları");
  await click(/^Bankaya yattı/);
  const dialog = within(await screen.findByRole("dialog"));
  const days = dialog.getAllByRole("checkbox");
  days.forEach((day) => {
    fireEvent.click(day);
  });
  dialog.getByRole("button", { name: "Bankaya yaz" });
  fireEvent.click(days[0] as HTMLElement);
  await fill("Kesilen komisyon", "10,00");
  await click("Bankaya yaz");
  await screen.findByText(/bankaya yazıldı/);
  await waitFor(() =>
    expect(
      venue
        .call<{ rows: unknown[] }[]>("treasury.claims")
        .every(({ rows }) => rows.length === 0)
    ).toBe(true)
  );
  await screen.findByText("Bekleyen alacak yok.");
});

it("shows on Bugün how the day goes, what is late and what is left to set up", async () => {
  const venue = openVenue();
  const station = venue.save<{ id: string; version: number }>(
    "kitchen.station",
    { name: "Izgara", target_min: 10 }
  );
  const open = venue.call<{ order: OrderView }>("orders.line.add", {
    order: null,
    open: { kind: "counter" },
    line: {
      product: venue.product("Köfte", 25_000, { station: station.id }).id,
    },
  }).order;
  venue.call("orders.send", { order: open.id });
  venue.at("2026-12-24T09:00");
  await openProgram("Bugün", { venue });
  await screen.findByText("Gün sonu yapılmadı");
  await screen.findByText(/22\.12\.2026 · 0,00 TL satış, 0 adisyon/);
  await screen.findByText("Açık adisyon, 250,00 TL");
  await screen.findByText("Izgara · 1 gün 20 sa önce gönderildi");
  // The dish and the order are there already; the rest waits.
  await screen.findByText("2 / 5 tamamlandı");
  await click("Hızlı satış");
  await screen.findByRole("heading", { name: "Satış" });
});

it("takes the last day's end back from its row, and the day is closed anew", async () => {
  const venue = openVenue();
  pay(venue, order(venue, 30_000));
  await openProgram("Kasa", { venue });
  await tab("Gün sonu");
  await click("Gün sonu yap");
  await fill(/Sayılan/, "290,00");
  await fill(/^Fark nedeni/, "Yanlış sayıldı");
  await click("Kasayı kapat");
  await screen.findByText("Eksik 10,00 TL");
  await click("Geri al: 22.12.2026");
  const question = await screen.findByRole("dialog", {
    name: /gün sonu geri alınsın mı/,
  });
  fireEvent.click(within(question).getByRole("button", { name: "Geri al" }));
  await screen.findByText("Gün sonu geri alındı.");
  await screen.findByText("Henüz kapanmış gün yok.");
  await screen.findByText(/^Açık gün: 22\.12\.2026\./);
});

it("asks once more about a count far from the till's sum", async () => {
  const venue = openVenue();
  pay(venue, order(venue, 500_000));
  await openProgram("Kasa", { venue });
  await tab("Gün sonu");
  await click("Gün sonu yap");
  await fill(/Sayılan/, "500,00");
  await fill(/^Fark nedeni/, "Sayım");
  await click("Kasayı kapat");
  await screen.findByText(/Yine de kapatılsın mı/);
  expect(
    venue.call<{ rows: DayEndRow[] }>("treasury.session.list", {}).rows
  ).toEqual([]);
  await click("Evet, yine de");
  await waitFor(() =>
    expect(
      venue.call<{ rows: DayEndRow[] }>("treasury.session.list", {}).rows
    ).toMatchObject([{ tills: [{ difference: -450_000 }] }])
  );
});
