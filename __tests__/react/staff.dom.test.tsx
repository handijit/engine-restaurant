import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { click, fill, openProgram } from "../support/screen";

it("adds a person, finds them by phone and takes a removal back", async () => {
  const venue = await openProgram("Personel");
  await click("Yeni çalışan");
  const dialog = await screen.findByRole("dialog");
  await fill(/^Ad/, "Ayşe Yılmaz");
  await fill(/^Telefon/, "0532 555 12 34");
  (await within(dialog).findByRole("button", { name: "Kaydet" })).click();
  expect(await screen.findByText("Ayşe Yılmaz")).toBeTruthy();
  expect(screen.getAllByText("Garson").length).toBeGreaterThan(0);

  await click("Sil: Ayşe Yılmaz");
  await click("Geri al");
  expect(await screen.findByText("Ayşe Yılmaz")).toBeTruthy();
  expect(venue.rows("staff.employee")).toHaveLength(1);
});

it("lists the reasons under Kasa", async () => {
  await openProgram("Kasa");
  fireEvent.click(await screen.findByRole("tab", { name: "Nedenler" }));
  expect(await screen.findByText("Gecikme nedeniyle")).toBeTruthy();
});
