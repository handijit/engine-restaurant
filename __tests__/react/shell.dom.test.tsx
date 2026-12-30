import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { defineRestaurantProgram } from "@handijitcom/engine-restaurant";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, onTestFinished } from "vitest";

import { helpOf } from "../../lib/react/help";
import { MENU, SETTINGS_ITEM } from "../../lib/react/menu";
import { toursOf } from "../../lib/react/tours";
import { openVenue } from "../support/restaurant";
import { click, openProgram } from "../support/screen";

const press = (key: string): void => {
  fireEvent.keyDown(document.body, { key, code: key });
};

it("takes an order with the keys: the sale, the kitchen, the payment", async () => {
  const venue = openVenue();
  venue.product("Çay", 2_000);
  await openProgram("Personel", { venue });
  press("F2");
  await click(/^Çay/);
  await screen.findByRole("button", { name: "Mutfağa gönder" });
  press("F5");
  await screen.findByText("Mutfağa gönderildi.");
  press("F4");
  expect(await screen.findByRole("dialog")).toBeTruthy();
});

it("pays, sends and prints the bill of a table's open order with F4, F5 and F8", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Ayran", 3_000);
  await openProgram("Masalar", { venue });
  await click(/^Masa 1/);
  await click(/^Ayran/);
  await screen.findByRole("button", { name: "Mutfağa gönder" });
  press("F5");
  await screen.findByText("Mutfağa gönderildi.");
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Mutfağa gönder" })).toBeNull()
  );
  press("F5");
  await screen.findByText("Gönderilecek yeni ürün yok.");
  press("F8");
  await screen.findByText("Hesap istendi");
  press("F4");
  expect(await screen.findByRole("dialog", { name: /^Ödeme al/ })).toBeTruthy();
});

it("says why F4, F5 and F8 can do nothing", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Ayran", 3_000);
  await openProgram("Kasa", { venue });
  await screen.findByRole("heading", { name: "Kasa" });
  for (const key of ["F4", "F5", "F8"]) press(key);
  await waitFor(() =>
    expect(
      screen.getAllByText("Önce bir masa ya da sipariş açın.").length
    ).toBeGreaterThan(0)
  );
  press("F6");
  await click(/^Masa 1/);
  await screen.findByText("Henüz ürün yok.");
  press("F4");
  expect(await screen.findByText("Önce ürün ekleyin.")).toBeTruthy();
});

it("says in a café where the order is sent in its own word, in the help too", async () => {
  const venue = openVenue({ kind: "cafe" });
  venue.product("Latte", 12_000);
  await openProgram("Personel", { venue });
  press("F2");
  await click(/^Latte/);
  await click("Hazırlığa gönder");
  await screen.findByText("Hazırlığa gönderildi.");
  const said = (kind: string) =>
    JSON.stringify(
      helpOf(
        defineRestaurantProgram({
          id: "deneme",
          name: "Deneme",
          glyph: "program-frame",
        }).forKind(kind)
      ).find(({ id }) => id === "order")
    );
  expect(said("cafe")).toContain("Hazırlığa");
  expect(said("restaurant")).toContain("Mutfağa");
});

it("opens the page of what the search finds", async () => {
  const venue = openVenue();
  venue.save("party.contact", { name: "Deniz Şahin", phone: "05321112233" });
  await openProgram("Personel", { venue });
  fireEvent.keyDown(document.body, { key: "k", code: "KeyK", ctrlKey: true });
  const box = await screen.findByPlaceholderText(/adisyon no ara$/);
  fireEvent.change(box, { target: { value: "sahin" } });
  const found = await screen.findByRole("option", { name: /Deniz Şahin/ });
  expect(within(found).getByText("Müşteri")).toBeTruthy();
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() =>
    expect(
      screen.getAllByRole("heading").map(({ textContent }) => textContent)
    ).toContain("Deniz Şahin")
  );
});

it("tells a kind of business only of the tours it has the screens for", () => {
  const program = defineRestaurantProgram({
    id: "deneme",
    name: "Deneme",
    glyph: "program-frame",
  });
  const ids = (kind: string) =>
    toursOf(program.forKind(kind)).map(({ id }) => id);
  expect(ids("restaurant")).toContain("reservation");
  expect(ids("restaurant")).not.toContain("stamps");
  expect(ids("fast_food")).toContain("stamps");
  expect(ids("fast_food")).not.toContain("reservation");
});

/** The program as each kind of business sees it, and before one is chosen. */
const FACES = (() => {
  const program = defineRestaurantProgram({
    id: "deneme",
    name: "Deneme",
    glyph: "program-frame",
  });
  return [
    ["no kind", program] as const,
    ...program.kinds.map(
      ({ value }) => [value, program.forKind(value)] as const
    ),
  ];
})();

it.each(FACES)("walks the whole sidebar in its order: %s", (_, face) => {
  const [general] = toursOf(face);
  expect(general?.id).toBe("general");
  expect(general?.steps.map(({ id }) => id)).toEqual([
    ...face.menu,
    "settings",
    "help",
  ]);
  expect(general?.steps.map(({ title }) => title)).toEqual([
    ...face.menu.map((item) => MENU[item].label),
    "Ayarlar",
    "Yardım",
  ]);
  expect(general?.steps.slice(0, -1).map(({ route }) => route)).toEqual([
    ...face.menu.map((item) => MENU[item].route),
    SETTINGS_ITEM.route,
  ]);
});

it.each(FACES)("says nothing of what the business lacks: %s", (_, face) => {
  const said = [
    ...toursOf(face).flatMap(({ steps, summary, title }) => [
      title,
      summary,
      ...steps.flatMap((step) => [step.title, step.content]),
    ]),
    ...helpOf(face).flatMap(({ body, keywords = [], summary, title }) => [
      title,
      summary,
      ...keywords,
      renderToStaticMarkup(<>{body}</>),
    ]),
  ].join("\n");
  // Each word with the module it belongs to, looked for at the start of a word.
  for (const [module, word] of [
    ["floor", "masa|salon"],
    ["reservations", "rezerv"],
    ["loyalty", "damga|kahve"],
    ["delivery", "paket servis"],
  ] as const)
    if (!face.isModuleOn(module))
      expect(said).not.toMatch(new RegExp(`(?<!\\p{L})(?:${word})`, "iu"));
  if (face.term("waiter") !== "Garson") expect(said).not.toMatch(/garson/iu);
  expect(said).not.toMatch(/kebap|undefined|false/iu);
});

it("shows a tour's steps on the order in view, also with a table's order open in a tab behind", async () => {
  // jsdom has no layout: what stands in a tab behind is not drawn.
  const isShown = (element: Element | null): boolean =>
    element === null ||
    ((element as HTMLElement).style.display !== "none" &&
      isShown(element.parentElement));
  Object.assign(Element.prototype, {
    checkVisibility(this: Element): boolean {
      return isShown(this);
    },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(Element.prototype, "checkVisibility");
  });
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Çay", 2_000);
  const orders = () => document.querySelectorAll(".restaurant-order").length;
  await openProgram("Masalar", { venue });
  await click(/^Masa 1/);
  await waitFor(() => expect(orders()).toBe(1));
  fireEvent.click(screen.getByRole("link", { name: "Satış" }));
  await waitFor(() => expect(orders()).toBe(2));
  press("F1");
  await click(/^Ödeme alın ve bölün/);
  // A step whose target is not on view is passed over in silence.
  await screen.findByText(/^Ürün eklenince altta Ödeme al çıkar/);
});
