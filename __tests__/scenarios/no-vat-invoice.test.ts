// An order without VAT is invoiced with the reason its writer chooses; the payment never waits for it.
import type {
  OrderAnswer,
  OrderDetail,
  TenderChoice,
} from "@handijitcom/engine-restaurant";
import { expect, it } from "vitest";

import { openVenue } from "../support/restaurant";
import type { AnyRow } from "../support/restaurant";

const CODE = "335";

it.each(["card", "company"])("invoices dishes whose %s has no VAT", (whose) => {
  const place = openVenue();
  if (whose === "company")
    place.call("core.settings.save", { key: "company.vat_rate", value: 0 });
  const add = (order: string | null, product: AnyRow): string =>
    place.call<OrderAnswer>("orders.line.add", {
      order,
      open: { kind: "counter" },
      line: { product: product.id, qty: 10_000 },
    }).order.id;
  const free = whose === "card" ? { vat_rate: 0 } : {};
  const first = add(null, place.product("Çorba", 10_000, free));
  const order = add(first, place.product("Kola", 12_000, { vat_rate: 2_000 }));
  const cash = place
    .call<readonly TenderChoice[]>("treasury.tenders")
    .find(({ kind }) => kind === "cash");
  place.call("billing.pay", {
    order,
    payments: [{ tender: cash?.id, amount: 22_000, given: 22_000 }],
  });
  const detail = () => place.call<OrderDetail>("orders.detail", { order });
  expect(detail().order.status).toBe("paid");

  const guest = place.save("party.contact", { name: "Ece", kind: "customer" });
  const { id, version } = place.call<AnyRow>("billing.invoice.draft", {
    order,
    contact: guest.id,
  });
  const asked = { invoice: id, version };
  // Without a reason it stays a draft, and the order as it was.
  expect(place.refusal("billing.invoice.issue", asked)).toBe("INVALID");
  expect(detail()).toMatchObject({
    order: { status: "paid" },
    invoice: { isDraft: true },
  });
  place.call("billing.invoice.issue", { ...asked, exemption: CODE });
  expect(detail().invoice).toMatchObject({ isDraft: false });
  expect(
    place
      .engine()
      .services.documents.get(id as never)
      ?.lines.map(({ exemptionCode, vatRate }) => [vatRate, exemptionCode])
  ).toEqual([
    [0, CODE],
    [2_000, null],
  ]);
});

it("asks no more when the card says why, and writes a draft's reason beforehand", () => {
  const place = openVenue();
  const said = place.product("Çorba", 10_000, { vat_rate: 0, exemption: CODE });
  const unsaid = place.product("Ekmek", 1_000, { vat_rate: 0 });
  const guest = place.save("party.contact", { name: "Ece", kind: "customer" });
  const cash = place
    .call<readonly TenderChoice[]>("treasury.tenders")
    .find(({ kind }) => kind === "cash");
  const draftOf = (product: AnyRow, amount: number): AnyRow => {
    const { order } = place.call<OrderAnswer>("orders.line.add", {
      order: null,
      open: { kind: "counter" },
      line: { product: product.id, qty: 10_000 },
    });
    place.call("billing.pay", {
      order: order.id,
      payments: [{ tender: cash?.id, amount, given: amount }],
    });
    return place.call<AnyRow>("billing.invoice.draft", {
      order: order.id,
      contact: guest.id,
    });
  };
  const first = draftOf(said, 10_000);
  place.call("billing.invoice.issue", {
    invoice: first.id,
    version: first.version,
  });
  const second = draftOf(unsaid, 1_000);
  const { version } = place.call<AnyRow>("billing.invoice.exemption", {
    invoice: second.id,
    version: second.version,
    exemption: CODE,
  });
  place.call("billing.invoice.issue", { invoice: second.id, version });
  for (const { id } of [first, second])
    expect(
      place
        .engine()
        .services.documents.get(id as never)
        ?.lines.map(({ exemptionCode }) => exemptionCode)
    ).toEqual([CODE]);

  // A card that sells with VAT again keeps no reason.
  place.save("catalog.product", { vat_rate: 1_000 }, said);
  expect(
    place.call<AnyRow>("catalog.product:get", said.id)["exemption"]
  ).toBeNull();
});
