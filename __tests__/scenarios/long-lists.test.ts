// Lists longer than any page: what is added up or decided out of one takes every row of it.
import type {
  DayBlocker,
  OrderAnswer,
  ToBuy,
} from "@handijitcom/engine-restaurant";
import { expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { AnyRow } from "../support/restaurant";
import { shop, TL } from "../support/shop";

it("counts every packet that keeps the day open", () => {
  const place = shop();
  const { id: contact } = place.customer("Ayşe Yılmaz");
  const { id: address } = place.address(contact);
  for (let index = 0; index < 501; index += 1)
    place.bring(contact, { address });
  const { blockers } = place.call<{ blockers: readonly DayBlocker[] }>(
    "treasury.session.read"
  );
  expect(blockers).toEqual([
    {
      action: "deliveries",
      text: expect.stringContaining("501 paket") as string,
    },
  ]);
});

it("does not ask twice for what is on the oldest of many orders", () => {
  const place = larder();
  const supplier = place.save("party.contact", {
    kind: "supplier",
    name: "Hal Toptan",
  }).id;
  const [flour, salt] = ["Un", "Tuz"].map((name) =>
    place.material(name, { critical: 5 * KG, purchase_price: 10_000 })
  ) as [AnyRow, AnyRow];
  const ask = (material: string) =>
    place.call("inventory.order.save", {
      supplier,
      lines: [{ material, qty: 5 * KG, unitPrice: 10_000, vatRate: 100 }],
    });
  ask(flour.id);
  for (let index = 0; index < 1_000; index += 1) ask(salt.id);
  expect(
    place.call<ToBuy[]>("inventory.toBuy").find(({ name }) => name === "Un")
  ).toMatchObject({ ordered: 5 * KG, suggested: 0 });
});

it("writes every invoice of a customer on the statement", () => {
  const place = shop();
  const { id: contact } = place.customer("Yıldız İnşaat");
  const { order } = place.call<OrderAnswer>("orders.line.add", {
    order: null,
    open: { kind: "counter" },
    line: { product: place.product("Köfte", 100 * TL).id },
  });
  place.call("billing.pay", {
    order: order.id,
    payments: [{ tender: place.tender("cash"), amount: 100 * TL }],
  });
  const draft = place.call<AnyRow>("billing.invoice.draft", {
    order: order.id,
    contact,
  });
  place.call("billing.invoice.issue", {
    invoice: draft.id,
    version: draft.version,
  });
  // Years of invoices, without the hours it takes to issue them one by one.
  place.engine().data.db.exec(`
    CREATE TEMP TABLE copy AS SELECT d.* FROM commercialdocument_document d WHERE d.id = '${draft.id}';
    CREATE TEMP TABLE many AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000)
      SELECT copy.*, n.i AS i FROM copy, n;
    UPDATE many SET id = substr(id, 1, 31) || printf('x%04d', i), number = number || '-' || i;
    ALTER TABLE many DROP COLUMN i;
    INSERT INTO commercialdocument_document SELECT * FROM many;
    CREATE TEMP TABLE lines AS SELECT l.*, many.id AS document FROM commercialdocument_line l, many WHERE l.document_id = '${draft.id}';
    UPDATE lines SET id = document, document_id = document;
    ALTER TABLE lines DROP COLUMN document;
    INSERT INTO commercialdocument_line SELECT * FROM lines;`);
  const { rows } = place.call<{ rows: readonly { label: string }[] }>(
    "party.account.statement",
    { contact }
  );
  expect(rows.filter(({ label }) => label.startsWith("Fatura"))).toHaveLength(
    1_001
  );
});
