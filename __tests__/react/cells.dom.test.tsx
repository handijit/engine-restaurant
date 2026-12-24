// Every table says how its cells are edited or why they are not (TASARIM section 6), and what is
// typed in a cell is written as the record's form writes it.
import { today } from "@handijitcom/date";
import type { ReservationView } from "@handijitcom/engine-restaurant";
import { undeclaredCells } from "@handijitcom/qa";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, it } from "vitest";

import { larder } from "../support/larder";
import { click, openProgram, tab, type } from "../support/screen";
import { shop } from "../support/shop";

const MENU = [
  "Bugün",
  "Paket servis",
  "Rezervasyonlar",
  "Menü",
  "Stok",
  "Kampanyalar",
  "Müşteriler",
  "Kasa",
  "Personel",
];
const tabs = (): HTMLElement[] => screen.queryAllByRole("tab");
const settle = (): Promise<void> =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)));
it("leaves no column of any table unexplained", async () => {
  const venue = larder({ kind: "restaurant", at: `${today()}T15:00` });
  venue.call("sample.load");
  await openProgram("Bugün", { venue });
  const found = new Set<string>();
  const tables = new Set<string>();
  const read = async (): Promise<void> => {
    await settle();
    for (const one of undeclaredCells()) found.add(one);
    for (const one of screen.queryAllByRole("table"))
      tables.add(one.getAttribute("aria-label") ?? "");
  };
  const to = async (item: string, at: number): Promise<void> => {
    fireEvent.click(screen.getAllByRole("link", { name: item })[0]!);
    await settle();
    const wanted = tabs()[at];
    if (wanted !== undefined) fireEvent.click(wanted);
    await read();
  };
  for (const item of MENU) {
    await to(item, 0);
    const count = Math.max(tabs().length, 1);
    for (let at = 0; at < count; at += 1) {
      await to(item, at);
      const heading = screen.queryAllByRole("heading")[0]?.textContent;
      const [, row] = screen.queryAllByRole("row");
      if (row === undefined) continue;
      fireEvent.click(row);
      await read();
      // A record's own page: its tabs are read as well.
      if (screen.queryAllByRole("heading")[0]?.textContent === heading)
        continue;
      for (let own = 1; own < tabs().length; own += 1) {
        fireEvent.click(tabs()[own] as HTMLElement);
        await read();
      }
    }
  }
  // The sample fills the lists: the walk is not over empty pages.
  expect(tables.size).toBeGreaterThan(30);
  expect([...found]).toEqual([]);
}, 180_000);

it("edits a product's price in the list, and a dish of portions on its page", async () => {
  const venue = shop({});
  const soup = venue.product("Çorba", 10_000);
  const kebab = venue.product("Kebap", 0, {
    has_portions: true,
    portions: [
      { name: "Tam", price: 40_000, factor: 10_000 },
      { name: "Yarım", price: 25_000, factor: 5_000 },
    ],
  });
  await openProgram("Menü", { venue });
  await type(/^Fiyat.*100,00/, "120");
  await waitFor(() => {
    expect(venue.call("catalog.product:get", soup.id)).toMatchObject({
      price: 12_000,
    });
  });
  const row = (await screen.findByText("Kebap")).closest("tr") as HTMLElement;
  expect(within(row).queryByRole("button", { name: /^Fiyat/ })).toBeNull();
  await click("Kebap");
  await type(/^Fiyat \(KDV dahil\).*250,00/, "260");
  await waitFor(() => {
    expect(venue.call("catalog.product:get", kebab.id)).toMatchObject({
      portions: [{ price: 40_000 }, { price: 26_000 }],
    });
  });
});

it("moves a reservation from its cells while the guests are waited for", async () => {
  const place = shop({ at: `${today()}T19:40` });
  place.customer("Demir Ailesi");
  const { id } = place.call<ReservationView>("reservations.book", {
    contactId: place.rows("party.contact")[0]?.id,
    startsAt: `${today()}T21:00`,
    minutes: 120,
    guests: 4,
    tables: [],
  });
  await openProgram("Rezervasyonlar", { venue: place });
  const kept = (): ReservationView | undefined =>
    place
      .call<{ rows: readonly ReservationView[] }>("reservations.list", {})
      .rows.find((row) => row.id === id);
  await type(/^Kişi.*4/, "6");
  await waitFor(() => expect(kept()).toMatchObject({ guests: 6 }));
  await type(/^Not/, "Pencere kenarı");
  await waitFor(() => expect(kept()).toMatchObject({ note: "Pencere kenarı" }));
  await type(/^Saat.*21:00/, "20:30");
  await waitFor(() =>
    expect(kept()).toMatchObject({ startsAt: `${today()}T20:30` })
  );
  place.call("reservations.cancel", { id });
  await tab("Liste");
  await screen.findByText("Pencere kenarı");
  expect(screen.queryByRole("button", { name: /^Not/ })).toBeNull();
});
