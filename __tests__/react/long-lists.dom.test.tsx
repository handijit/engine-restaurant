import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { shop } from "../support/shop";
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
