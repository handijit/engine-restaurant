import { uniqueKey } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Kurus, Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import type {
  CalculationInput,
  CommercialDocument,
  VatCorrection,
} from "@handijitcom/domain-commercial-document";
import type { WarehouseId } from "@handijitcom/domain-stock";
import type { MovementId } from "@handijitcom/domain-treasury";
import type { CompanyClock } from "@handijitcom/engine-kit/sqlite";
import {
  omit,
  ONE,
  purchaseLine,
  purchasePaper,
  purchaseSums,
  purchaseTaxes,
  qtyText,
  restaurantError,
} from "@handijitcom/engine-restaurant";
import type {
  GoodsDetail,
  PurchaseCorrection,
  PurchaseSums,
  PurchaseTax,
} from "@handijitcom/engine-restaurant";

import type { BusinessDays } from "./business-day";
import type { Payments } from "./payments";
import { RESTAURANT_TABLE } from "./schema";
import type { RestaurantServices } from "./services";
import type { PurchaseOrders } from "./purchase-orders";
import { needBought } from "./stockroom";
import type { Material, Stockroom } from "./stockroom";
import type { Till } from "./till";

const GOODS_SOURCE = "restaurant.goods";
const SERIES = [
  { prefix: "ALS", name: "Alış faturası", documentType: "purchase_invoice" },
  { prefix: "SIP", name: "Tedarikçi siparişi", documentType: "purchase_order" },
  { prefix: "IAD", name: "Alış iadesi", documentType: "purchase_return" },
] as const;

type GoodsRow = {
  readonly id: string;
  readonly version: number;
  readonly kind: "receipt" | "return";
  readonly contact_id: string | null;
  readonly document_id: string | null;
  readonly payment_movement_id: MovementId | null;
  readonly reversed_at: string | null;
  readonly date: string;
  readonly doc_no: string;
};
type LineRow = {
  readonly id: string;
  readonly material_id: string;
  readonly pack: string;
  readonly factor: number;
  readonly qty: number;
  readonly unit_price: number;
  readonly vat_rate: number;
  readonly total: number;
  readonly vat: number;
  readonly unit_cost: number;
  readonly lot_id: string | null;
  readonly warehouse_id: WarehouseId;
};
/** What came, as the supplier's paper says it. */
type Received = {
  readonly supplier: string | null;
  readonly docNo: string;
  readonly date: string;
  readonly note: string;
  readonly pricesIncludeVat: boolean;
  /** The supplier's own VAT, where it is not the one worked out. */
  readonly vatCorrections: readonly PurchaseCorrection[];
  /** The depot it is put in; null: each material in its own. */
  readonly warehouse: string | null;
  /** The order it came of; null: none was given. */
  readonly order: string | null;
  /** How it was paid at once; null: it is owed, or nobody asks. */
  readonly tender: string | null;
  readonly lines: readonly {
    readonly material: string;
    /** What it is bought in; null: the material's own unit. */
    readonly pack: string | null;
    readonly qty: number;
    /** `Price4`, of one of what it is bought in. */
    readonly unitPrice: number;
    readonly vatRate: number;
    readonly expiresOn: string | null;
    /** The order's line it came of. */
    readonly orderLine: string | null;
  }[];
};

type Goods = {
  /** The number series of the purchase papers, made once for the file. */
  readonly installSeries: () => void;
  readonly receive: (received: Received) => string;
  /** Takes a receipt or a return back whole. */
  readonly reverse: (goods: string, reason: string) => void;
  /** Sends a part of a receipt back to its supplier: the goods leave and the debt falls. */
  readonly sendBack: (
    receipt: string,
    parts: readonly { readonly line: string; readonly qty: number }[],
    note: string
  ) => string;
  readonly detail: (goods: string) => GoodsDetail;
};

/** What comes from the suppliers and what goes back: the only place a debt to one begins. */
const createGoods = (
  data: DataContext,
  {
    clock,
    days,
    packOf,
    payments,
    purchases,
    services: { documents, party, products, stock, treasury },
    stockroom,
    till,
  }: {
    readonly clock: CompanyClock;
    readonly days: BusinessDays;
    readonly packOf: (material: Material, pack: string | null) => number;
    readonly payments: Pick<Payments, "accountOf">;
    readonly purchases: Pick<PurchaseOrders, "share">;
    readonly services: RestaurantServices;
    readonly stockroom: Stockroom;
    readonly till: Till;
  }
): Goods => {
  const { db } = data;
  const store = createStore<GoodsRow>(data, RESTAURANT_TABLE.goods);
  const lines = createStore<LineRow>(data, RESTAURANT_TABLE.goods_line);
  const goodsOf = (id: string): GoodsRow => {
    const row = store.get(id);
    if (row === undefined)
      throw restaurantError("NOT_FOUND", "Mal kabul bulunamadı.");
    return row;
  };
  /** The card says what the last delivery that stands cost. */
  const rememberPrice = (material: Material): void => {
    const last = db
      .prepare(
        `SELECT l.unit_cost AS cost FROM restaurant_goods_line l
          JOIN restaurant_goods g ON g.id = l.goods_id
          WHERE l.material_id = ? AND g.kind = 'receipt' AND g.reversed_at IS NULL AND l.unit_cost > 0
          ORDER BY g.date DESC, g.created_at DESC, l.id DESC LIMIT 1`
      )
      .get(material.id) as { cost: Price4 } | undefined;
    if (last !== undefined)
      products.variants.setPurchasePrice(material.variant, last.cost);
  };

  type Priced = Omit<LineRow, "id" | "lot_id"> & {
    readonly material: Material;
    readonly expiresOn: string | null;
  };
  const priced = ({
    date,
    lines: asked,
    pricesIncludeVat,
    vatCorrections,
    warehouse,
  }: Received): {
    readonly rows: readonly Priced[];
    readonly sums: PurchaseSums;
  } => {
    const into = warehouse === null ? null : stockroom.place(warehouse);
    const sums = purchaseSums(
      purchasePaper({ date, lines: asked, pricesIncludeVat, vatCorrections })
    );
    const rows = asked.map((line, at) => {
      const { expiresOn, material: id, pack, qty, unitPrice, vatRate } = line;
      const material = stockroom.material(id, "lines");
      needBought(material, "lines");
      if (material.expires && expiresOn === null)
        throw restaurantError(
          "INVALID",
          `${material.name} için son kullanma tarihini yazın.`,
          "lines"
        );
      const factor = packOf(material, pack);
      const { base, total, vat, vatAdjustment } = sums.lines[
        at
      ] as PurchaseSums["lines"][number];
      // The supplier's own VAT leaves another price without it.
      const net = !pricesIncludeVat
        ? unitPrice
        : vatAdjustment === 0
          ? (unitPrice * ONE) / (ONE + vatRate)
          : (base * 100 * ONE) / qty;
      return {
        material,
        material_id: id,
        pack: pack ?? "",
        factor,
        qty,
        unit_price: unitPrice,
        vat_rate: vatRate,
        total,
        vat,
        unit_cost: Math.round((net * ONE) / factor),
        expiresOn: material.expires ? expiresOn : null,
        warehouse_id: into ?? material.warehouse,
      };
    });
    return { rows, sums };
  };
  /**
   * The VAT of the supplier's paper beside what the document's lines come to: a delivery over its
   * order is written in two lines, whose own rounding is not the paper's.
   */
  const besideOwn = (
    { taxes }: PurchaseSums,
    lines: CalculationInput
  ): readonly VatCorrection[] => {
    const own = purchaseSums(lines).taxes;
    return taxes
      .map(({ rate, vat }) => {
        const plain = own.find((each) => each.rate === rate) as PurchaseTax;
        return {
          rate: rate as Pct2,
          difference: (vat - plain.vat) as Kurus,
          base: plain.base as Kurus,
        };
      })
      .filter(({ difference }) => difference !== 0);
  };
  /** The supplier's paper, made final: what is owed to them is written by it. */
  const post = (
    type: "purchase_invoice" | "purchase_return",
    supplier: string,
    {
      date,
      docNo,
      note,
      pricesIncludeVat,
      rows,
      sums,
    }: {
      readonly date: string;
      readonly docNo: string;
      readonly note: string;
      readonly pricesIncludeVat: boolean;
      readonly rows: readonly (Omit<Priced, "expiresOn"> & {
        /** The order's line this much of it came of. */
        readonly source?: string | null;
      })[];
      /** What it comes to by its own lines; the supplier's VAT is in it. */
      readonly sums?: PurchaseSums;
    }
  ) => {
    const lines = rows.map((row) => ({
      ...purchaseLine({
        qty: row.qty,
        unitPrice: row.unit_price,
        vatRate: row.vat_rate,
      }),
      item: { type: "product.variant", id: row.material.variant },
      description: [row.material.name, row.pack].filter(Boolean).join(", "),
      tracksStock: true,
      sourceLineId: row.source ?? null,
      warehouse: { type: "stock.warehouse", id: row.warehouse_id },
    }));

    const draft = documents.createDraft({
      type,
      date,
      accountId: payments.accountOf(supplier),
      externalRef: docNo === "" ? null : docNo,
      note: note === "" ? null : note,
      pricesIncludeVat,
      lines,
      vatCorrections:
        sums === undefined
          ? []
          : besideOwn(sums, { date, lines, pricesIncludeVat }),
    });
    return documents.finalize(draft.id, draft.version);
  };
  const paperOf = (id: string) => documents.get(id) as CommercialDocument;
  const totalOf = (id: string): number => paperOf(id).totals.payable as number;

  /** Money that goes out for it at once. */
  const payNow = (
    { docNo, supplier, tender: tenderId }: Received,
    total: number
  ): MovementId | null => {
    if (tenderId === null || total === 0) return null;
    const tender = till.tender(tenderId);
    if (tender.kind !== "cash" && tender.kind !== "transfer")
      throw restaurantError(
        "INVALID",
        "Alış bu ödeme türüyle ödenmez.",
        "tender"
      );
    const same = {
      accountId: till.accountOf(tender).id,
      amount: total as Kurus,
      date: days.need().date,
      method:
        tender.kind === "cash" ? ("cash" as const) : ("wire_transfer" as const),
      description: ["Malzeme alımı", docNo].filter(Boolean).join(" "),
    };
    if (supplier === null)
      return treasury.recordMovement({ ...same, kind: "expense" }).id;
    const { accountId: cashAccountId, ...rest } = same;
    return party.ledger.pay({
      ...rest,
      accountId: payments.accountOf(supplier),
      cashAccountId,
      allocate: "oldest",
    }).cash.sourceId as MovementId;
  };

  const addLines = (
    id: string,
    rows: readonly (Omit<Priced, "expiresOn"> & {
      readonly lot_id: string | null;
      readonly return_of_id?: string;
    })[]
  ): void => {
    for (const [sort, row] of rows.entries())
      lines.insert({ ...omit(row, "material"), goods_id: id, sort });
  };
  const lineRows = (id: string): readonly LineRow[] =>
    lines.list({ where: "goods_id = ?", params: [id], orderBy: "sort" });
  /** What each rate came to where the supplier has no paper. */
  const taxesOf = (rows: readonly LineRow[]): readonly PurchaseTax[] =>
    [...new Set(rows.map((row) => row.vat_rate))]
      .sort((a, b) => a - b)
      .map((rate) => {
        const own = rows.filter((row) => row.vat_rate === rate);
        return {
          rate,
          base: own.reduce((sum, { total, vat }) => sum + total - vat, 0),
          vat: own.reduce((sum, { vat }) => sum + vat, 0),
        };
      });
  /** How much of a receipt's line was sent back already. */
  const sentBack = (line: string): number =>
    (
      db
        .prepare(
          `SELECT COALESCE(SUM(l.qty), 0) AS qty FROM restaurant_goods_line l
            JOIN restaurant_goods g ON g.id = l.goods_id
            WHERE l.return_of_id = ? AND g.reversed_at IS NULL`
        )
        .get(line) as { qty: number }
    ).qty;

  return {
    installSeries: () => {
      for (const series of SERIES)
        if (
          documents.series.list({ documentType: series.documentType })
            .length === 0
        )
          documents.series.create({ ...series, isDefault: true });
    },
    receive: (received) => {
      const { date, docNo, note, pricesIncludeVat, supplier } = received;
      if (date > clock.today())
        throw restaurantError(
          "INVALID",
          "Mal kabul ileri bir tarihe yazılmaz.",
          "date"
        );
      if (
        supplier !== null &&
        docNo !== "" &&
        db
          .prepare(
            `SELECT 1 FROM restaurant_goods WHERE contact_id = ? AND doc_key = ?
              AND kind = 'receipt' AND reversed_at IS NULL`
          )
          .get(supplier, uniqueKey(docNo)) !== undefined
      )
        throw restaurantError(
          "CONFLICT",
          "Bu tedarikçinin bu numaralı belgesi daha önce girilmiş.",
          "docNo"
        );
      const { rows, sums } = priced(received);
      const document =
        supplier === null
          ? null
          : post("purchase_invoice", supplier, {
              date,
              docNo,
              note,
              pricesIncludeVat,
              sums,
              rows:
                received.order === null
                  ? rows
                  : purchases
                      .share(received.order, supplier, received.lines)
                      .flatMap((shares, at) =>
                        shares.map(({ line, qty }) => ({
                          ...(rows[at] as Priced),
                          qty,
                          source: line,
                        }))
                      ),
            });
      const total = document === null ? sums.total : totalOf(document.id);
      const { id } = store.insert({
        kind: "receipt",
        contact_id: supplier,
        order_id: received.order,
        doc_no: docNo,
        doc_key: uniqueKey(docNo),
        date,
        note,
        total,
        document_id: document?.id ?? null,
        payment_movement_id: payNow(received, total),
      });
      stock.goods.receive({
        source: { type: GOODS_SOURCE, id },
        date,
        lines: rows.map(({ expiresOn, factor, material, qty, ...row }) => ({
          variantId: material.variant,
          warehouseId: row.warehouse_id,
          quantity: Math.round((qty * factor) / ONE) as Qty4,
          unitCost: row.unit_cost as Price4,
          // The day is what tells one lot from another here.
          ...(expiresOn === null ? {} : { lot: expiresOn, expiresOn }),
        })),
      });
      addLines(
        id,
        rows.map(({ expiresOn, ...row }) => ({
          ...row,
          lot_id:
            expiresOn === null
              ? null
              : (
                  stock.lots.find(row.material.id as never, expiresOn) as {
                    id: string;
                  }
                ).id,
        }))
      );
      for (const { material, unit_cost } of rows)
        if (unit_cost > 0) rememberPrice(material);
      return id;
    },
    reverse: (id, reason) => {
      const goods = goodsOf(id);
      if (goods.reversed_at !== null)
        throw restaurantError("WRONG_STATUS", "Bu kayıt zaten geri alınmış.");
      if (
        store.list({
          where: "return_of_id = ? AND reversed_at IS NULL",
          params: [id],
        }).length > 0
      )
        throw restaurantError(
          "CONFLICT",
          "Bu mal kabulden iade yapılmış; önce iadeyi geri alın."
        );
      stock.reverse({ type: GOODS_SOURCE, id });
      if (goods.payment_movement_id !== null)
        treasury.takeBack(goods.payment_movement_id, {
          date: days.need().date,
          reason: ["Malzeme alımı geri alındı", reason]
            .filter(Boolean)
            .join(": "),
        });
      if (goods.document_id !== null)
        documents.cancel(goods.document_id, { reason, date: clock.today() });
      store.update(id, goods.version, {
        reversed_at: clock.now(),
        reverse_reason: reason,
      });
      for (const { material_id } of lineRows(id))
        rememberPrice(stockroom.material(material_id));
    },
    sendBack: (receipt, parts, note) => {
      const goods = goodsOf(receipt);
      if (goods.kind !== "receipt" || goods.reversed_at !== null)
        throw restaurantError("WRONG_STATUS", "Bu kayıttan iade yapılmaz.");
      if (goods.contact_id === null)
        throw restaurantError(
          "CONFLICT",
          "Tedarikçisi yazılmamış mal kabulden iade yapılmaz; fire yazın ya da mal kabulü geri alın."
        );
      const known = lineRows(receipt);
      const rows = parts.map(({ line, qty }) => {
        const sold = known.find((each) => each.id === line);
        if (sold === undefined)
          throw restaurantError("NOT_FOUND", "Satır bulunamadı.", "lines");
        const material = stockroom.material(sold.material_id, "lines");
        const left = sold.qty - sentBack(line);
        if (qty > left)
          throw restaurantError(
            "INVALID",
            `${material.name}: en çok ${qtyText(left, sold.pack === "" ? material.unit : sold.pack)} iade edilir.`,
            "lines"
          );
        return {
          material,
          material_id: sold.material_id,
          pack: sold.pack,
          factor: sold.factor,
          qty,
          unit_price: sold.unit_price,
          vat_rate: sold.vat_rate,
          total: Math.round((sold.total * qty) / sold.qty),
          vat: Math.round((sold.vat * qty) / sold.qty),
          unit_cost: sold.unit_cost,
          lot_id: sold.lot_id,
          warehouse_id: sold.warehouse_id,
          return_of_id: line,
        };
      });
      const { pricesIncludeVat } = paperOf(goods.document_id as string);
      const date = clock.today();
      const document = post("purchase_return", goods.contact_id, {
        date,
        docNo: "",
        note,
        pricesIncludeVat,
        rows,
      });
      const { id } = store.insert({
        kind: "return",
        contact_id: goods.contact_id,
        doc_no: goods.doc_no,
        doc_key: uniqueKey(goods.doc_no),
        date,
        note,
        total: totalOf(document.id),
        document_id: document.id,
        return_of_id: receipt,
      });
      for (const { factor, lot_id, material, qty, warehouse_id } of rows)
        stockroom.takeOut({
          source: { type: GOODS_SOURCE, id },
          material,
          qty: Math.round((qty * factor) / ONE),
          date,
          kind: "purchase_return",
          lotId: lot_id,
          warehouse: warehouse_id,
          note,
        });
      addLines(id, rows);
      return id;
    },
    detail: (id) => {
      const head = db
        .prepare(
          `SELECT g.id AS id, g.kind AS kind, g.contact_id AS contactId, c.name AS supplier,
              g.doc_no AS docNo, g.date AS date, g.note AS note, g.total AS total,
              g.document_id AS documentId, g.reversed_at AS reversedAt, g.reverse_reason AS reverseReason,
              g.return_of_id AS returnOf, g.order_id AS orderId,
              (SELECT d.number FROM commercialdocument_document d WHERE d.id = g.order_id) AS orderNo, g.payment_movement_id IS NOT NULL AS isPaid
            FROM restaurant_goods g LEFT JOIN party_contact c ON c.id = g.contact_id WHERE g.id = ?`
        )
        .get(id) as
        | (Omit<
            GoodsDetail,
            "isPaid" | "lines" | "returns" | "subtotal" | "taxes"
          > & {
            documentId: string | null;
            isPaid: number;
          })
        | undefined;
      if (head === undefined)
        throw restaurantError("NOT_FOUND", "Mal kabul bulunamadı.");
      const { documentId, ...said } = head;
      const written = lineRows(id);
      const taxes =
        documentId === null
          ? taxesOf(written)
          : purchaseTaxes(paperOf(documentId).taxes);
      return {
        ...said,
        subtotal: taxes.reduce((sum, { base }) => sum + base, 0),
        taxes,
        isPaid: head.isPaid === 1,
        returns: db
          .prepare(
            `SELECT id, date, total FROM restaurant_goods
              WHERE return_of_id = ? AND reversed_at IS NULL ORDER BY date, id`
          )
          .all(id) as GoodsDetail["returns"][number][],
        lines: written.map((row) => {
          const { expiresOn, name, place, unit } = db
            .prepare(
              `SELECT p.name AS name, u.symbol AS unit,
                  (SELECT t.expires_on FROM stock_lot t WHERE t.id = ?2) AS expiresOn,
                  (SELECT w.name FROM stock_warehouse w WHERE w.id = ?3) AS place
                FROM product_product p JOIN product_unit u ON u.id = p.base_unit_id WHERE p.id = ?1`
            )
            .get(row.material_id, row.lot_id, row.warehouse_id) as {
            expiresOn: string | null;
            name: string;
            place: string;
            unit: string;
          };
          return {
            id: row.id,
            materialId: row.material_id,
            name,
            unit: row.pack === "" ? unit : row.pack,
            qty: row.qty,
            unitPrice: row.unit_price,
            vatRate: row.vat_rate,
            amount: row.total - row.vat,
            expiresOn,
            place,
            returnable: head.kind === "return" ? 0 : row.qty - sentBack(row.id),
          };
        }),
      };
    },
  };
};

export type { Goods, Received };
export { createGoods, GOODS_SOURCE };
