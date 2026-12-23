import { expect, it } from "vitest";

import { openVenue } from "../support/restaurant";
import type { AnyRow } from "../support/restaurant";

it("keeps who works here by their duty, found by name, duty and phone", () => {
  const venue = openVenue();
  const names = (input: object): unknown[] =>
    venue.rows("staff.employee", { ...input }).map(({ name }) => name);
  const ayse = venue.save<AnyRow>("staff.employee", {
    name: "Ayşe Yılmaz",
    duty: "waiter",
    phone: "0532 555 12 34",
  });
  venue.save("staff.employee", { name: "Can Kurt", duty: "courier" });
  expect(ayse).toMatchObject({ duty: "waiter", active: true });
  expect(names({})).toEqual(["Ayşe Yılmaz", "Can Kurt"]);
  expect(names({ filters: { duty: ["courier"] } })).toEqual(["Can Kurt"]);
  for (const search of ["ayse", "0532 555", "555 12 34", "1234", "garson"])
    expect(names({ search })).toEqual(["Ayşe Yılmaz"]);

  const cashier = venue.save<AnyRow>(
    "staff.employee",
    { duty: "cashier" },
    ayse
  );
  expect(cashier).toMatchObject({
    name: "Ayşe Yılmaz",
    duty: "cashier",
    phone: "+905325551234",
  });
  const left = venue.save<AnyRow>("staff.employee", { active: false }, cashier);
  expect(left).toMatchObject({ duty: "cashier", active: false });
  expect(names({ filters: { active: true } })).toEqual(["Can Kurt"]);
  venue.call("staff.employee:remove", { id: left.id, version: left.version });
  expect(names({})).toEqual(["Can Kurt"]);
  expect(
    venue.call("staff.employee:restore", {
      id: left.id,
      version: left.version + 1,
    })
  ).toMatchObject({ name: "Ayşe Yılmaz" });
});
