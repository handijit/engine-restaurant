import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { Larder } from "../support/larder";
import { shop, TL } from "../support/shop";
import { click, openProgram, tab } from "../support/screen";

/** More than one page of a list. */
const MANY = 205;

it("reads the orders to the first one, in Kasa and on the customer's page", async () => {
  const place = shop();
  const { id: contact } = place.customer("Ayşe Yılmaz");
  const { id: address } = place.address(contact);
  for (let index = 0; index < MANY; index += 1)
    place.bring(contact, { address });
  const orders = async (): Promise<number> =>
    within(await screen.findByRole("table")).getAllByRole("row").length - 1;

  await openProgram("Kasa", { venue: place });
  await tab(/Adisyonlar/);
  await screen.findByText(/205 adisyon, ilk 200 satır/);
  expect(await orders()).toBe(200);
  await click("Daha fazla göster");
  await screen.findByText(/^205 adisyon$/);
  expect(await orders()).toBe(MANY);
  expect(
    screen.queryByRole("button", { name: "Daha fazla göster" })
  ).toBeNull();

  fireEvent.click(screen.getByRole("link", { name: "Müşteriler" }));
  fireEvent.click(await screen.findByText("Ayşe Yılmaz"));
  await tab(/Adisyonlar|Siparişler/);
  await screen.findByText(/205 adisyon, ilk 200 satır/);
  await click("Daha fazla göster");
  await screen.findByText(/^205 adisyon$/);
  expect(await orders()).toBe(MANY);
});

/** The lists that grow with the days, each filled past its first page. */
const GROWING: readonly {
  readonly list: string;
  readonly noun: string;
  readonly menu: string;
  readonly tabs: readonly (string | RegExp)[];
  /** The row opened on the way to the list. */
  readonly row?: string;
  /** Its table, where the page has others. */
  readonly table: string | RegExp;
  readonly fill: (place: Larder, index: number) => void;
}[] = [
  {
    list: "a material's movements",
    noun: "hareket",
    menu: "Stok",
    tabs: ["Hareketler"],
    row: "Un",
    table: "Stok hareketleri",
    fill: (place) => {
      const [flour] = place.rows("inventory.material");
      place.receive([{ material: flour?.id, qty: KG }]);
    },
  },
  {
    list: "the goods received",
    noun: "kayıt",
    menu: "Stok",
    tabs: [/^Mal kabul/],
    table: /./,
    fill: (place) => {
      const [flour] = place.rows("inventory.material");
      place.receive([{ material: flour?.id, qty: KG }]);
    },
  },
  {
    list: "the counts",
    noun: "sayım",
    menu: "Stok",
    tabs: [/^Sayım/],
    table: "Sayımlar",
    fill: (place) => {
      const { id: count } = place.call<{ id: string }>("inventory.count.start");
      place.call("inventory.count.cancel", { count });
    },
  },
  {
    list: "the recipes",
    noun: "ürün",
    menu: "Menü",
    tabs: ["Reçeteler"],
    table: "Reçeteler",
    fill: (place, index) => {
      place.product(`Yemek ${String(index)}`, 100 * TL);
    },
  },
  {
    list: "the till's movements",
    noun: "hareket",
    menu: "Kasa",
    tabs: [/hareketleri/],
    table: /./,
    fill: (place) => {
      place.call("treasury.entry", {
        kind: "cash_in",
        tender: place.tender("cash"),
        amount: TL,
        description: "Bozuk para",
      });
    },
  },
];

it.each(GROWING)("reads $list to the last row", async (given) => {
  const place = larder();
  place.material("Un");
  for (let index = 0; index < MANY; index += 1) given.fill(place, index);
  await openProgram(given.menu, { venue: place });
  if (given.row !== undefined)
    fireEvent.click(await screen.findByText(given.row));
  for (const each of given.tabs) await tab(each);
  const rows = async (): Promise<number> =>
    within(
      await screen.findByRole("table", { name: given.table })
    ).getAllByRole("row").length - 1;
  await screen.findByText(new RegExp(`${given.noun}, ilk 200 satır`));
  expect(await rows()).toBe(200);
  await click("Daha fazla göster");
  await screen.findByText(new RegExp(`^20[5-9] ${given.noun}$`));
  expect(await rows()).toBeGreaterThanOrEqual(MANY);
});
