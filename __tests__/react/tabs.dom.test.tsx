// The screens stay open in tabs: a dialog that saved is not left behind, a deleted record neither.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { click, fill, openProgram, submit, takeBack } from "../support/screen";
import { openVenue } from "../support/restaurant";
import { shop } from "../support/shop";

/** The open tabs, in their order. */
const strip = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(".hd-tab-strip__name"),
];
const names = (): (string | null)[] => strip().map((tab) => tab.textContent);
const show = (name: string): void => {
  fireEvent.click(
    strip().find((tab) => tab.textContent === name) as HTMLElement
  );
};
const press = (key: string): void => {
  fireEvent.keyDown(document.body, { key, ctrlKey: true });
};

it("closes the dialog that saved before it goes to the record, and opens it again as often as asked", async () => {
  const place = await openProgram("Müşteriler", { venue: shop() });
  for (const name of ["Ayşe Yılmaz", "Ali Kaya"]) {
    press("n");
    await screen.findByRole("dialog");
    await fill(/^Ad(?!r)/, name);
    await submit("Kaydet");
    await screen.findByRole("heading", { name });
    show("Müşteriler");
    await waitFor(() =>
      expect(screen.getAllByText(name).length).toBeGreaterThan(0)
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  }
  // Closed without saving, the same keys open it once more.
  press("n");
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  press("n");
  await screen.findByRole("dialog");
  expect(place.rows("party.contact")).toHaveLength(2);
});

it("puts the list in the place of a deleted record's tab", async () => {
  const place = shop();
  place.customer("Ayşe Yılmaz");
  await openProgram("Müşteriler", { venue: place });
  await click("Ayşe Yılmaz");
  await waitFor(() => expect(names()).toContain("Ayşe Yılmaz"));
  await click("Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name: "Sil" }));
  await submit("Kaydı sil");
  await waitFor(() => expect(names()).not.toContain("Ayşe Yılmaz"));
  expect(names()).toContain("Müşteriler");
  await screen.findByText(/^Henüz/);
  // Its "Geri al" brings the record back before the user, from whatever tab they are in by then.
  fireEvent.click(await screen.findByRole("link", { name: "Menü" }));
  await screen.findByRole("heading", { name: "Menü" });
  await takeBack("Kayıt silindi.");
  await waitFor(() => expect(names()).toContain("Ayşe Yılmaz"));
  await screen.findByRole("heading", { name: "Ayşe Yılmaz" });
});

it("does not keep a table's tab once its order is paid", async () => {
  const place = shop();
  place.table("Masa 1");
  place.product("Çay", 2_000);
  await openProgram("Masalar", { venue: place });
  await click(/^Masa 1/);
  await click(/^Çay/);
  await click("Ödeme al");
  await submit("Ödemeyi al");
  await waitFor(() => expect(names()).not.toContain("Masa 1"));
});

it("begins a packet and a reservation from the customer's page with the customer in it", async () => {
  const place = shop();
  place.product("Pide", 250_00);
  place.customer("Ayşe Yılmaz");
  await openProgram("Müşteriler", { venue: place });
  const begin = async (name: string): Promise<void> => {
    await click("Diğer işlemler");
    fireEvent.click(await screen.findByRole("menuitem", { name }));
  };
  const named = async (within_: HTMLElement): Promise<void> => {
    await waitFor(() => {
      expect(
        within(within_).getByRole("combobox", { name: /^Müşteri/ })
      ).toHaveProperty("value", expect.stringContaining("Ayşe Yılmaz"));
    });
  };
  await click("Ayşe Yılmaz");
  await begin("Rezervasyon al");
  const dialog = await screen.findByRole("dialog");
  await named(dialog);
  fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  await begin("Paket sipariş al");
  await named(await screen.findByTestId("delivery-new"));
});

it.each([
  ["restaurant", "Masalar"],
  ["cafe", "Satış"],
  ["fast_food", "Satış"],
])("has one tab for the page the program opens on: %s", async (kind, start) => {
  await openProgram(start, { venue: openVenue({ kind }) });
  await waitFor(() => expect(names()).toEqual([start]));
  fireEvent.click(screen.getByRole("link", { name: "Bugün" }));
  await waitFor(() => expect(names()).toEqual([start, "Bugün"]));
  fireEvent.click(screen.getByRole("link", { name: start }));
  await screen.findByRole("heading", { name: start });
  expect(names()).toEqual([start, "Bugün"]);
});
