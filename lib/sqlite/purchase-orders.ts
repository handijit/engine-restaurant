import type { DataContext } from "@handijitcom/data/sqlite";
import type {
  CommercialDocument,
  DocumentSummary,
  VatCorrection,
} from "@handijitcom/domain-commercial-document";
import type { ProductId, ProductVat } from "@handijitcom/domain-product";
import type { CompanyClock } from "@handijitcom/engine-kit/sqlite";
import {
  ONE,
  purchaseLine,
  purchaseTaxes,
  restaurantError,
} from "@handijitcom/engine-restaurant";
import type {
  PurchaseCorrection,
  PurchaseOrderDetail,
  PurchaseOrderRow,
  PurchaseStatus,
  ToBuy,
} from "@handijitcom/engine-restaurant";

import type { Payments } from "./payments";
import type { RestaurantServices } from "./services";
import { needBought } from "./stockroom";
import type { Material, Stockroom } from "./stockroom";
import { createWork } from "./work";

const TYPE = "purchase_order";

/** What the line was ordered in, kept with it. */
type Ordered = {
  readonly material: string;
  /** "" is the material's own unit. */
  readonly pack: string;
  readonly factor: number;
};
type Asked = {
  readonly supplier: string;
  readonly deliveryDate: string | null;
  readonly note: string;
  readonly vatCorrections: readonly PurchaseCorrection[];
  readonly lines: readonly {
    readonly material: string;
    readonly pack: string | null;
    readonly qty: number;
    /** `Price4` without VAT, of one of what it is bought in. */
    readonly unitPrice: number;
    readonly vatRate: number;
  }[];
};
/** What came of an ordered line, as a delivery writes it. */
type Came = {
  readonly orderLine: string | null;
  readonly material: string;
  readonly pack: string | null;
  readonly qty: number;
};
/** A part of a delivery's line: of an order, or over it. */
type Share = { readonly line: string | null; readonly qty: number };

type PurchaseOrders = {
  /** A draft written new, or written over. */
  readonly save: (
    draft: { readonly id: string; readonly version: number } | null,
    asked: Asked
  ) => string;
  /** Drafts of what is to be bought, one for each supplier. */
  readonly draftFrom: (
    rows: readonly {
      readonly material: string;
      readonly supplier: string;
      /** In the material's own unit. */
      readonly qty: number;
    }[]
  ) => readonly string[];
  readonly remove: (id: string, version: number) => void;
  /** Sipariş ver: numbered, and never changed again. */
  readonly give: (id: string, version: number) => void;
  readonly cancel: (id: string, reason: string) => void;
  /** The rest is not waited for any more, or is again. */
  readonly close: (id: string) => void;
  readonly reopen: (id: string) => void;
  readonly detail: (id: string) => PurchaseOrderDetail;
  readonly list: (asked: {
    readonly search: string;
    readonly offset: number;
    readonly limit: number;
  }) => { readonly rows: readonly PurchaseOrderRow[]; readonly total: number };
  /** How much of each material is ordered and has not come, in its own unit. */
  readonly onTheWay: () => ReadonlyMap<string, number>;
  /** Some of a material is still to come, or is on a draft. */
  readonly awaits: (material: string) => boolean;
  /** Shares what came between the order's lines and what is over them. */
  readonly share: (
    order: string,
    supplier: string | null,
    lines: readonly Came[]
  ) => readonly (readonly Share[])[];
};

/** What is ordered from the suppliers: drafts, what was given and what is still to come. */
const createPurchaseOrders = (
  { db }: Pick<DataContext, "db">,
  {
    clock,
    packOf,
    payments,
    services: { documents, products },
    stockroom,
  }: {
    readonly clock: CompanyClock;
    readonly packOf: (material: Material, pack: string | null) => number;
    readonly payments: Pick<Payments, "accountOf">;
    readonly services: Pick<RestaurantServices, "documents" | "products">;
    readonly stockroom: Stockroom;
  }
): PurchaseOrders => {
  const orderOf = (id: string): CommercialDocument => {
    const document = documents.get(id);
    if (document?.type !== TYPE)
      throw restaurantError("NOT_FOUND", "Sipariş bulunamadı.");
    return document;
  };
  const orderedOf = ({
    priceBasis,
  }: CommercialDocument["lines"][number]): Ordered => priceBasis as Ordered;
  const draftOf = (id: string): CommercialDocument => {
    const order = orderOf(id);
    if (order.status !== "draft")
      throw restaurantError(
        "WRONG_STATUS",
        "Verilmiş sipariş değişmez; iptal edip yenisini yazın."
      );
    return order;
  };
  /** What is still to come of each line. */
  const waitingOf = ({
    id,
    lines,
    status,
  }: CommercialDocument): ReadonlyMap<string, number> =>
    new Map(
      status === "cancelled"
        ? []
        : status === "draft"
          ? lines.map((line) => [line.id, line.quantity])
          : documents
              .remaining(id, "purchase_invoice")
              .map((line) => [line.lineId, line.remaining as number])
    );
  const statusOf = (
    order: Pick<DocumentSummary, "closedBy" | "id" | "status">
  ): PurchaseStatus => {
    if (order.status === "draft" || order.status === "cancelled")
      return order.status;
    if (order.status === "closed")
      return order.closedBy === "manual" ? "closed" : "done";
    const { lines } = orderOf(order.id);
    const waiting = waitingOf(orderOf(order.id));
    return lines.some((line) => waiting.get(line.id) !== line.quantity)
      ? "partial"
      : "given";
  };
  const supplierOf = db.prepare(
    `SELECT c.id AS id, c.name AS name FROM party_account a JOIN party_contact c ON c.id = a.contact_id
      WHERE a.id = ?`
  );

  const save: PurchaseOrders["save"] = (
    draft,
    { deliveryDate, lines, note, supplier, vatCorrections }
  ) => {
    const today = clock.today();
    if (deliveryDate !== null && deliveryDate < today)
      throw restaurantError(
        "INVALID",
        "Teslim tarihi geçmiş bir gün olamaz.",
        "deliveryDate"
      );
    const header = {
      date: today,
      deliveryDate,
      accountId: payments.accountOf(supplier),
      note: note === "" ? null : note,
      vatCorrections: vatCorrections as readonly VatCorrection[],
      lines: lines.map(({ material: id, pack, qty, unitPrice, vatRate }) => {
        const material = stockroom.material(id, "lines");
        needBought(material, "lines");
        const ordered: Ordered = {
          material: id,
          pack: pack ?? "",
          factor: packOf(material, pack),
        };
        return {
          item: { type: "product.variant", id: material.variant },
          description: material.name,
          ...purchaseLine({ qty, unitPrice, vatRate }),
          priceBasis: ordered,
        };
      }),
    };
    if (draft === null)
      return documents.createDraft({ type: TYPE, ...header }).id;
    draftOf(draft.id);
    return documents.updateDraft(draft.id, draft.version, header).id;
  };

  // Years of orders name a material: those it came whole of, called off or closed are not opened.
  // CROSS JOIN starts at the material; SQLite else goes through the lines of every paper.
  const naming = db.prepare(
    `SELECT DISTINCT d.id AS id FROM product_variant v
      CROSS JOIN commercialdocument_line l ON l.item_type = 'product.variant' AND l.item_id = v.id AND l.deleted_at IS NULL
      JOIN commercialdocument_document d ON d.id = l.document_id AND d.type = '${TYPE}' AND d.deleted_at IS NULL
      LEFT JOIN commercialdocument_line_progress p ON p.line_id = l.id
      WHERE v.product_id = ? AND COALESCE(p.invoiced_quantity, 0) < l.quantity
        AND NOT EXISTS (SELECT 1 FROM commercialdocument_event e WHERE e.document_id = d.id
          AND (e.kind = 'cancelled' OR e.kind = 'closed' AND NOT EXISTS (SELECT 1 FROM commercialdocument_event r
            WHERE r.document_id = d.id AND r.kind = 'reopened')))`
  );
  const firstPack = db.prepare(
    `SELECT name, factor FROM restaurant_material_pack
      WHERE material_id = ? AND deleted_at IS NULL ORDER BY sort LIMIT 1`
  );

  return {
    save,
    draftFrom: (rows) => {
      const suppliers = [...new Set(rows.map(({ supplier }) => supplier))];
      return suppliers.map((supplier) =>
        save(null, {
          supplier,
          deliveryDate: null,
          note: "",
          vatCorrections: [],
          lines: rows
            .filter((row) => row.supplier === supplier)
            .map(({ material, qty }) => {
              // It is asked for the way it comes: whole boxes, enough for what is missing.
              const pack = firstPack.get(material) as
                { name: string; factor: number } | undefined;
              const factor = pack?.factor ?? ONE;
              return {
                material,
                pack: pack?.name ?? null,
                qty: pack === undefined ? qty : Math.ceil(qty / factor) * ONE,
                unitPrice: Math.round(
                  (stockroom.material(material, "rows").cost * factor) / ONE
                ),
                vatRate: (
                  products.vat.of(
                    material as ProductId,
                    "purchase"
                  ) as ProductVat
                ).rate,
              };
            }),
        })
      );
    },
    remove: (id, version) => {
      draftOf(id);
      documents.removeDraft(id, version);
    },
    give: (id, version) => {
      const { date } = draftOf(id);
      const today = clock.today();
      documents.finalize(
        id,
        date === today
          ? version
          : documents.updateDraft(id, version, { date: today }).version
      );
    },
    cancel: (id, reason) => {
      const order = orderOf(id);
      if (statusOf(order) !== "given")
        throw restaurantError(
          "WRONG_STATUS",
          "Yalnız malı gelmemiş sipariş iptal edilir; kalanı beklemiyorsanız “Kalanı bekleme” deyin."
        );
      documents.cancel(id, { reason, date: clock.today() });
    },
    close: (id) => {
      const status = statusOf(orderOf(id));
      if (status !== "partial")
        throw restaurantError(
          "WRONG_STATUS",
          "Bu siparişin beklenen kalanı yok."
        );
      documents.close(id);
    },
    reopen: (id) => {
      if (statusOf(orderOf(id)) !== "closed")
        throw restaurantError("WRONG_STATUS", "Bu sipariş kapatılmamış.");
      documents.reopen(id);
    },
    detail: (id) => {
      const order = orderOf(id);
      const waiting = waitingOf(order);
      const { id: supplierId, name: supplier } = supplierOf.get(
        order.accountId
      ) as { id: string; name: string };
      return {
        id,
        version: order.version,
        number: order.number,
        status: statusOf(order),
        date: order.date,
        deliveryDate: order.deliveryDate,
        supplierId,
        supplier,
        note: order.note ?? "",
        subtotal: order.totals.subtotal,
        taxes: purchaseTaxes(order.taxes),
        vatCorrections: order.vatCorrections,
        total: order.totals.payable,
        cancelReason: order.cancelReason,
        lines: order.lines.map((line) => {
          const { material, pack } = orderedOf(line);
          return {
            id: line.id,
            materialId: material,
            name: line.description,
            unit:
              pack === ""
                ? (
                    db
                      .prepare(
                        `SELECT u.symbol AS unit FROM product_product p
                          JOIN product_unit u ON u.id = p.base_unit_id WHERE p.id = ?`
                      )
                      .get(material) as { unit: string }
                  ).unit
                : pack,
            pack: pack === "" ? null : pack,
            qty: line.quantity,
            waiting: waiting.get(line.id) ?? 0,
            unitPrice: line.unitPrice,
            vatRate: line.vatRate,
            amount: line.baseAmount,
          };
        }),
        goods: db
          .prepare(
            `SELECT g.id AS id, g.date AS date, g.doc_no AS docNo, g.total AS total FROM restaurant_goods g
              WHERE g.order_id = ? AND g.reversed_at IS NULL ORDER BY g.date, g.created_at`
          )
          .all(id) as PurchaseOrderDetail["goods"][number][],
      };
    },
    list: ({ limit, offset, search }) => {
      const { rows, total } = documents.list({
        types: [TYPE],
        limit,
        offset,
        ...(search === "" ? {} : { search }),
      });
      const work = createWork({ db }, "purchase")(rows.map(({ id }) => id));
      return {
        total,
        rows: rows.map((order) => ({
          id: order.id,
          number: order.number,
          date: order.date,
          deliveryDate: order.deliveryDate,
          supplier: (supplierOf.get(order.accountId) as { name: string }).name,
          work: work(order.id),
          total: order.totals.payable,
          status: statusOf(order),
        })),
      };
    },
    awaits: (material) =>
      (naming.all(material) as { id: string }[]).some(({ id }) => {
        const order = orderOf(id);
        // Reopened once, and closed again since.
        if (statusOf(order) === "closed") return false;
        const waiting = waitingOf(order);
        return order.lines.some(
          (line) =>
            orderedOf(line).material === material &&
            (waiting.get(line.id) as number) > 0
        );
      }),
    onTheWay: () => {
      const coming = new Map<string, number>();
      // A draft counts too: what is written on it is not asked for a second time.
      for (const { id } of documents.list({
        types: [TYPE],
        status: ["draft", "final"],
        limit: Number.MAX_SAFE_INTEGER,
      }).rows) {
        const order = orderOf(id);
        const waiting = waitingOf(order);
        for (const line of order.lines) {
          const { factor, material } = orderedOf(line);
          coming.set(
            material,
            (coming.get(material) ?? 0) +
              Math.round(((waiting.get(line.id) as number) * factor) / ONE)
          );
        }
      }
      return coming;
    },
    share: (id, supplier, lines) => {
      const order = orderOf(id);
      if (order.status !== "final")
        throw restaurantError(
          "WRONG_STATUS",
          "Bu siparişten beklenen mal yok."
        );
      if ((supplierOf.get(order.accountId) as { id: string }).id !== supplier)
        throw restaurantError(
          "INVALID",
          "Sipariş başka bir tedarikçiye verilmiş.",
          "supplier"
        );
      const waiting = new Map(waitingOf(order));
      return lines.map(({ material, orderLine, pack, qty }) => {
        if (orderLine === null) return [{ line: null, qty }];
        const line = order.lines.find((one) => one.id === orderLine);
        const ordered = line === undefined ? null : orderedOf(line);
        if (ordered?.material !== material || ordered.pack !== (pack ?? ""))
          throw restaurantError(
            "INVALID",
            "Gelen malzeme siparişteki satıra uymuyor.",
            "lines"
          );
        // More came than was asked for: what is over is no part of the order.
        const left = waiting.get(orderLine) as number;
        const of = Math.min(left, qty);
        waiting.set(orderLine, left - of);
        return [
          { line: orderLine, qty: of },
          { line: null, qty: qty - of },
        ].filter((share) => share.qty > 0);
      });
    },
  };
};

/** Takes what is on its way off what is to be bought. */
const lessOnTheWay = (
  needed: Pick<ToBuy, "critical" | "stock" | "weekly">,
  ordered: number
): number =>
  Math.max(
    0,
    needed.critical - needed.stock - ordered + Math.max(needed.weekly, 0)
  );

export type { PurchaseOrders };
export { createPurchaseOrders, lessOnTheWay };
