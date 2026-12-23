import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { defineRestaurantProgram } from "@handijitcom/engine-restaurant";
import { expect, it } from "vitest";

import { helpOf } from "../../lib/react/help";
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
        }).forKind(kind).term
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
  for (const { menu, value } of program.kinds.map(({ value: kind }) => ({
    value: kind,
    menu: program.forKind(kind).menu,
  }))) {
    const [general] = toursOf(program.forKind(value));
    expect(general?.steps.map(({ id }) => id)).toEqual([...menu, "help"]);
  }
});
