import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { click, fill, openProgram, takeBack } from "../support/screen";
import { openVenue } from "../support/restaurant";

const save = async (name = "Kaydet"): Promise<void> => {
  const dialog = await screen.findByRole("dialog");
  within(dialog).getByRole("button", { name }).click();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

it("shows a product's card, runs it out for the day and closes it", async () => {
  const venue = openVenue();
  const options = venue.save("catalog.option-group", {
    name: "Pişme",
    min_select: 0,
    max_select: 1,
    options: [{ name: "Az", effect: "choose" }],
  });
  const steak = venue.product("Bonfile", 60_000, {
    option_groups: [options.id],
    has_portions: true,
    portions: [{ name: "Tam", price: 60_000 }],
  });
  await openProgram("Menü", { venue });
  (await screen.findByText("Bonfile")).click();
  expect(await screen.findByText("Pişme")).toBeTruthy();
  expect(screen.getByText("Tam")).toBeTruthy();

  await screen.findByText("%10, Firma ayarından");
  await click("Düzenle: Diğer bilgiler");
  await fill(/^KDV oranı/, "20");
  await save();
  await screen.findByText("%20");
  await click("Düzenle: Mutfak ve satış ekranı");
  await fill(/^Mutfak adı/, "BONFİLE");
  await save();
  expect(await screen.findByText("BONFİLE")).toBeTruthy();
  await click("Düzenle: Seçenekler ve içerik");
  (await screen.findByRole("button", { name: "Süt" })).click();
  await save();
  expect(await screen.findByText("Süt")).toBeTruthy();

  await click("Tükendi");
  await click("Yeniden satışa aç");
  await takeBack("Bonfile yeniden satışta.");
  await waitFor(() =>
    expect(
      venue.rows("catalog.product", { filters: { "sold-out": true } })
    ).toHaveLength(1)
  );
  expect(venue.call("catalog.product:get", steak.id)).toMatchObject({
    kitchen_name: "BONFİLE",
    allergens: [{ allergen: "milk" }],
  });
});

it("adds a menu's parts by name and shows every list of the page", async () => {
  const venue = openVenue();
  const burger = venue.product("Burger", 30_000);
  venue.save("catalog.menu", {
    name: "Burger Menü",
    group: venue.group("Menüler"),
    price: 36_000,
    choices: [{ part: "Ana ürün", product: burger.id }],
  });
  await openProgram("Menü", { venue });
  await click(/^Yeni ürün/);
  await screen.findByRole("dialog", { name: /Yeni ürün/ });
  await click("Vazgeç");
  for (const [tab, text] of [
    ["Seçenekler", "Pişme derecesi"],
    ["Gruplar", "Yemekler"],
    ["Hazırlık noktaları", "15 dk"],
    ["Hazır notlar", "Acısız"],
    ["Kurallar", "KDV oranları"],
  ] as const) {
    screen.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
    expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
  }
  screen.getByRole("tab", { name: /^Menüler/ }).click();
  (await screen.findByText("Burger Menü")).click();
  expect(await screen.findByText("Ana ürün")).toBeTruthy();
  expect(screen.getByText("Burger")).toBeTruthy();
});
