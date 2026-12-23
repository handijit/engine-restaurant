import { expect, it } from "vitest";

import { larder } from "../support/larder";
import { TL } from "../support/shop";

type Hit = {
  readonly kind: string;
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
};

it("finds a guest, a table, a dish and the newest order of a number", () => {
  const place = larder({ kind: "restaurant" });
  const find = (text: string): readonly Hit[] =>
    place.call<readonly Hit[]>("shell.search", { text });
  const table = place.table("Bahçe 7");
  const soup = place.product("Mercimek çorbası", 95 * TL);
  const guest = place.save("party.contact", {
    name: "Deniz Şahin",
    phone: "05321112233",
  });
  place.save("party.contact", { name: "Toptan Gıda", kind: "supplier" });
  const order = place.order({ product: soup.id }, null, {
    kind: "counter",
    contactId: guest.id,
  });
  const other = place.order({ product: soup.id }, null, { kind: "counter" });

  expect(find("sahin")).toMatchObject([
    { kind: "contact", id: guest.id, subtitle: "0532 111 22 33" },
  ]);
  expect(find("2233")).toMatchObject([{ kind: "contact", id: guest.id }]);
  expect(find("toptan")[0]).not.toHaveProperty("subtitle");
  expect(find("bahce")).toMatchObject([
    { kind: "table", id: table.id, title: "Bahçe 7" },
  ]);
  expect(find("mercimek")).toMatchObject([{ kind: "product", id: soup.id }]);
  const lentil = place.material("Kırmızı mercimek");
  expect(find("kirmizi")).toEqual([
    { kind: "material", id: lentil.id, title: "Kırmızı mercimek" },
  ]);
  expect(find("1").filter(({ kind }) => kind === "order")).toMatchObject([
    { id: order.id, subtitle: "22.12.2026 · Deniz Şahin" },
  ]);
  expect(find("2").filter(({ kind }) => kind === "order")).toMatchObject([
    { id: other.id, subtitle: "22.12.2026" },
  ]);
  expect(find("-")).toEqual([]);
  expect(find("2 1").filter(({ kind }) => kind === "order")).toEqual([]);

  place.pay(order);
  place.call("billing.invoice.draft", { order: order.id });
  expect(find("deniz")).toContainEqual(
    expect.objectContaining({ kind: "invoice", title: "Fatura taslağı" })
  );
});

it("asks for the first start only in a file nobody has used", () => {
  const place = larder({ kind: "restaurant" });
  const due = () => place.call<{ due: boolean }>("shell.firstRun").due;
  expect(due()).toBe(true);
  place.product("Çay", 20 * TL);
  expect(due()).toBe(false);
});
