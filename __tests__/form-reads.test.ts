// A form waits for what it reads, so a read the engine refuses would keep it closed for good: each
// is asked here as the screens ask it.
import { SETTING } from "@handijitcom/engine-restaurant";
import { expect, it } from "vitest";

import { shop } from "./support/shop";

it("answers everything the forms wait for", () => {
  const place = shop();
  place.zone("Merkez", ["Moda"], { fee: 0 });
  const person = place.customer("Zeki Ak", "0532 999 88 77");
  const other = place.customer("Zeki Ak", "0532 111 22 33");
  place.address(person.id);
  const [address] = place.rows("party.address") as [{ id: string }];
  const group = place.save("catalog.option-group", {
    name: "Boy",
    options: [{ name: "Büyük", effect: "choose" }],
  });
  const reads: readonly (readonly [string, unknown?])[] = [
    ["catalog.note:list", { limit: 100 }],
    ["party.duplicates.preview", { keep: person.id, merge: other.id }],
    [
      "party.duplicates.find",
      { name: "Zeki Ak", phone: "0532 999 88 77", exclude: person.id },
    ],
    ["floor.plan"],
    ["orders.active"],
    ["core.settings.get", { keys: [SETTING.menuLink] }],
    ["core.settings.get", { keys: [SETTING.reservedFor] }],
    ["delivery.couriers"],
    ["delivery.list", { tab: "preparing", limit: 100 }],
    ["delivery.zone:list", { limit: 100 }],
    ["delivery.zone.of", { address: address.id }],
    ["recipes.options", { group: group.id }],
    ["inventory.reasons"],
    ["treasury.tenders"],
    ["treasury.claims"],
    ["staff.tips.state"],
  ];
  const refused = reads.flatMap(([channel, input]) => {
    const answer = place.answer(channel, input) as { ok?: boolean };
    return answer.ok === false ? [channel] : [];
  });
  expect(refused).toEqual([]);
});
