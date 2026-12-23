import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { click, fill, openProgram, takeBack } from "../support/screen";

const submit = async (name: string): Promise<void> => {
  const dialog = await screen.findByRole("dialog");
  within(dialog).getByRole("button", { name }).click();
};

it("sets a hall up: the tables at once, then one moved and the move taken back", async () => {
  const venue = await openProgram("Masalar");
  await click("Yeni salon");
  await fill(/^Ad/, "Bahçe");
  await submit("Kaydet");
  await click("Toplu masa ekle");
  await submit("Masaları ekle");
  expect(await screen.findByRole("button", { name: /^Masa 10/ })).toBeTruthy();
  expect(venue.rows("floor.table")).toHaveLength(10);

  const place = () =>
    venue.read("SELECT x, y FROM restaurant_table WHERE name = 'Masa 1'");
  screen.getByRole("tab", { name: "Salon düzeni" }).click();
  await screen.findByText(/bir masa seçin/);
  await click(/^Masa 1 ?4/);
  await click("Boş yer: 2. sıra, 1. yer");
  await waitFor(() => expect(place()).toEqual([{ x: 0, y: 1 }]));
  await takeBack("Masa 1 taşındı.");
  await waitFor(() => expect(place()).toEqual([{ x: 0, y: 0 }]));
});
