import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { openVenue } from "../support/restaurant";
import { click, fill, openProgram, takeBack } from "../support/screen";

const submit = async (name: string): Promise<void> => {
  const dialog = await screen.findByRole("dialog");
  within(dialog).getByRole("button", { name }).click();
};

it("sets a hall up: the tables at once, then one moved and the move taken back", async () => {
  const venue = await openProgram("Masalar");
  screen.getByRole("tab", { name: "Salon düzeni" }).click();
  await click("Yeni salon");
  await fill(/^Ad/, "Balkon");
  await submit("Kaydet");
  (await screen.findByRole("tab", { name: /^Balkon/ })).click();
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Yeni salon" })).toBeNull()
  );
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

it("asks the menu's address once, then prints the tables' codes", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  await openProgram("Masalar", { venue });
  screen.getByRole("tab", { name: "Salon düzeni" }).click();
  await click("Masa karekodları");
  await fill(/internet adresi/, "menu.ornek.example");
  await click("Yazdır");
  await waitFor(() =>
    expect(
      venue.call("core.settings.get", { keys: ["menu.link"] })
    ).toMatchObject({ "menu.link": { value: "https://menu.ornek.example" } })
  );
});

it("takes a table and the hall off the plan and puts them back", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.table("Masa 2");
  await openProgram("Masalar", { venue });
  screen.getByRole("tab", { name: "Salon düzeni" }).click();
  await screen.findByText(/bir masa seçin/);
  await click(/^Masa 1 ?4/);
  await click("Kullanımdan kaldır: Masa 1");
  await click("Kullanıma al: İç salon / Masa 1");
  await click(/^Masa 1 ?4/);
  await click("Kullanımdan kaldır: İç salon");
  // The hall goes with its tables, and comes back with them.
  await click("Kullanıma al: İç salon");
  (await screen.findByRole("radio", { name: "İç salon" })).click();
  expect(await screen.findByRole("button", { name: /^Masa 1/ })).toBeTruthy();
});
