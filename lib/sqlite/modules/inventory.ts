import { newId, uniqueKey } from "@handijitcom/data";
import type { Qty4 } from "@handijitcom/decimal";
import { addDays } from "@handijitcom/date";
import type { UnitId } from "@handijitcom/domain-product";
import {
  PRODUCT_MODULE,
  productRecord,
} from "@handijitcom/domain-product/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  replaceChildren,
  searchClause,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  MATERIAL,
  ONE,
  qtyText,
  restaurantError,
  STOCK_STATES,
} from "@handijitcom/engine-restaurant";
import type {
  GoodsRowView,
  MaterialDetail,
  StockMovement,
  StockState,
  ToBuy,
} from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { COUNT_SOURCE } from "../counts";
import { GOODS_SOURCE } from "../goods";
import { day, id, nothing, written } from "../input";
import { distinct } from "../names";
import { BACK_SOURCE, DISH_SOURCE } from "../recipes";
import { RESTAURANT_TABLE } from "../schema";
import { needBought, worthOf } from "../stockroom";
import type { RestaurantWorld } from "../world";

/** What is written on the stock by hand. */
const HAND_SOURCE = "restaurant.stock_entry";
const LABELS: Readonly<Record<string, string>> = {
  [DISH_SOURCE]: "Satış",
  [BACK_SOURCE]: "İptal",
  [GOODS_SOURCE]: "Mal kabul",
  [COUNT_SOURCE]: "Sayım",
  [HAND_SOURCE]: "Stok düzeltme",
};
const KIND_LABELS: Readonly<Record<string, string>> = {
  scrap: "Fire",
  purchase_return: "Tedarikçiye iade",
};

type Pack = { readonly name: string; readonly factor: number };

const page = {
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(500).default(100),
};
const qty = z.number().int().positive("Miktarı yazın.").max(100_000_000_000);
const note = z.string().trim().max(300).default("");

/** The material's card: domain-product's, with what it is bought in and when it runs low. */
const materialRecord = ({
  clock,
  data,
  services: { products, stock },
  stockroom,
}: RestaurantWorld): RecordService => {
  const { db } = data;
  const packsOf = db.prepare(
    `SELECT name, factor FROM restaurant_material_pack
      WHERE material_id = ? AND deleted_at IS NULL ORDER BY sort`
  );
  const named = db.prepare(
    `SELECT p.id AS id, p.name AS name FROM product_product p
      JOIN restaurant_material_profile f ON f.product_id = p.id AND f.deleted_at IS NULL
      WHERE p.deleted_at IS NULL`
  );
  const byName = (name: string): readonly string[] =>
    (named.all() as { id: string; name: string }[])
      .filter((row) => uniqueKey(row.name) === uniqueKey(name))
      .map((row) => row.id);
  const usedIn = db.prepare(
    `SELECT p.name AS name FROM restaurant_recipe_line l
      JOIN restaurant_recipe r ON r.id = l.recipe_id AND r.deleted_at IS NULL
      JOIN product_product p ON p.id = r.product_id AND p.deleted_at IS NULL
      WHERE l.material_id = ?1 AND l.deleted_at IS NULL
      UNION ALL SELECT o.name FROM restaurant_option_recipe_delta d
      JOIN restaurant_option o ON o.id = d.option_id AND o.deleted_at IS NULL
      WHERE d.material_id = ?1 AND d.deleted_at IS NULL LIMIT 1`
  );
  const useOf = (material: string): string | undefined =>
    (usedIn.get(material) as { name: string } | undefined)?.name;
  const state = (): string => `CASE WHEN f.is_made = 1 THEN 'made'
    WHEN EXISTS (SELECT 1 FROM stock_balance b JOIN stock_lot l ON l.id = b.lot_key
      WHERE b.variant_id = v.id AND b.quantity > 0 AND l.expires_on < '${clock.today()}') THEN 'expired'
    WHEN COALESCE(s.quantity, 0) <= 0 AND (o.min_qty IS NOT NULL OR EXISTS (
      SELECT 1 FROM stock_movement m WHERE m.variant_id = v.id)) THEN 'out'
    WHEN COALESCE(s.quantity, 0) <= o.min_qty THEN 'critical' ELSE 'enough' END`;
  const view = tableView(data, {
    table: PRODUCT_MODULE.tables.find(
      ({ name }) => name === "product_product"
    ) as never,
    joins: `JOIN restaurant_material_profile f ON f.product_id = t.id AND f.deleted_at IS NULL
      JOIN product_variant v ON v.product_id = t.id AND v.deleted_at IS NULL
      JOIN product_unit u ON u.id = t.base_unit_id
      LEFT JOIN stock_item_total s ON s.variant_id = v.id
      LEFT JOIN stock_item_policy o ON o.variant_id = v.id AND o.deleted_at IS NULL`,
    select:
      () => `t.name AS name, u.symbol AS unit, f.is_made AS is_made, o.min_qty AS critical,
      v.purchase_price AS purchase_price, t.vat_rate AS vat_rate, t.tracking = 'lot' AS expires,
      t.status = 'active' AS active, COALESCE(s.quantity, 0) AS stock, COALESCE(s.value, 0) AS value,
      v.id AS variant, ${state()} AS state`,
    booleans: ["is_made", "expires", "active"],
    sorts: { name: "t.name_sort", stock: "stock" },
    filters: {
      active: "(t.status = 'active')",
      state: (value) => {
        const wanted = value as readonly StockState[];
        return {
          sql: `${state()} IN (${wanted.map(() => "?").join()})`,
          params: [...wanted],
        };
      },
    },
    read: ({ id: material, variant }) => ({
      packs: (packsOf.all(material as string) as Pack[]).map((row) => ({
        ...row,
      })),
      barcode:
        (
          db
            .prepare(
              `SELECT code FROM product_barcode WHERE variant_id = ? AND deleted_at IS NULL
                ORDER BY created_at, id LIMIT 1`
            )
            .get(variant as string) as { code: string } | undefined
        )?.code ?? null,
    }),
  });
  const unitId = (symbol: string): UnitId =>
    (
      db
        .prepare("SELECT id FROM product_unit WHERE symbol = ?")
        .get(symbol) as { id: UnitId }
    ).id;
  const card = productRecord(data, products, {
    kinds: ["consumable"],
    codePrefix: "H",
    priceIncludesVat: false,
    extra: {
      input: (draft, { value }) => {
        if (byName(value("name") as string).some((one) => one !== draft.id))
          throw restaurantError("CONFLICT", "Bu adla bir malzeme var.", "name");
        const before = draft.id === null ? null : view.get(draft.id);
        const isMade = value("is_made") === true;
        const expires = !isMade && value("expires") === true;
        if (before !== null) {
          if (before["is_made"] !== isMade)
            throw restaurantError(
              "INVALID",
              "Bu seçim sonradan değişmez; yeni bir malzeme ekleyin.",
              "is_made"
            );
          const use = useOf(draft.id as string);
          if (before["unit"] !== value("unit") && use !== undefined)
            throw restaurantError(
              "INVALID",
              `Birim değişmez: “${use}” reçetesinde kullanılıyor.`,
              "unit"
            );
          if (before["expires"] !== expires && before["stock"] !== 0)
            throw restaurantError(
              "INVALID",
              "Stokta malzeme varken bu seçim değişmez; önce stoğu sıfırlayın.",
              "expires"
            );
        }
        return {
          ...draft,
          baseUnitId: unitId(value("unit") as string),
          trackStock: !isMade,
          tracking: expires ? "lot" : "none",
          expiryKind: expires ? "use_by" : "none",
          issueRule: "fefo",
        };
      },
      save: (material, { value }) => {
        const isMade = value("is_made") === true;
        replaceChildren(
          data,
          RESTAURANT_TABLE.material_profile,
          { product_id: material },
          [],
          [{ is_made: isMade }]
        );
        replaceChildren(
          data,
          RESTAURANT_TABLE.material_pack,
          { material_id: material },
          ["name_key"],
          isMade
            ? []
            : distinct(
                (value("packs") ?? []) as readonly Pack[],
                ({ name }) => name,
                "packs"
              ).map(({ factor, name }, sort) => ({
                name,
                name_key: uniqueKey(name),
                factor,
                sort,
              }))
        );
        const { variant } = stockroom.material(material);
        const warehouseId = stockroom.warehouse();
        const critical = (
          isMade ? null : (value("critical") ?? null)
        ) as Qty4 | null;
        if (
          (stock.policies.get(variant, warehouseId)?.minQty ?? null) !==
          critical
        )
          stock.policies.save({
            variantId: variant,
            warehouseId,
            minQty: critical,
          });
      },
    },
  });
  const { get, list } = view;
  return {
    list,
    get,
    find: (_field, value) => byName(value),
    save: (save, previous) => card.save(save, previous),
    remove: (item) => {
      const use = useOf(item.id);
      if (use !== undefined)
        throw restaurantError(
          "CONFLICT",
          `“${use}” reçetesinde kullanılıyor; önce reçeteden çıkarın ya da kullanımdan kaldırın.`
        );
      card.remove(item);
    },
    restore: (item) => {
      card.restore(item);
      return get(item.id) as NonNullable<ReturnType<typeof get>>;
    },
    undoInsert: (item) => {
      card.undoInsert(item);
    },
  };
};

/** `inventory`: what there is of each material, what comes, what is lost and what is counted. */
const inventoryModule = (world: RestaurantWorld): OperationTable => {
  const {
    bridge,
    clock,
    counts,
    data: { db },
    goods,
    operations,
    recipes,
    services: { stock },
    stockroom,
  } = world;
  const byHand = () => ({ type: HAND_SOURCE, id: newId() });

  const detail = (material: string): MaterialDetail => {
    const item = stockroom.material(material);
    const held = item.isMade ? 0 : stockroom.onHand(item);
    const cost = recipes.unitCost(item);
    const today = clock.today();
    return {
      id: item.id,
      variantId: item.variant,
      name: item.name,
      unit: item.unit,
      isMade: item.isMade,
      expires: item.expires,
      stock: held,
      value: worthOf(Math.max(held, 0), cost),
      critical:
        stock.policies.get(item.variant, stockroom.warehouse())?.minQty ?? null,
      cost,
      packs: (
        db
          .prepare(
            `SELECT name, factor FROM restaurant_material_pack
              WHERE material_id = ? AND deleted_at IS NULL ORDER BY sort`
          )
          .all(material) as Pack[]
      ).map((row) => ({ ...row })),
      lots: stock.queries.byLot(item.variant).map((lot) => ({
        id: lot.lotId,
        expiresOn: lot.expiresOn,
        qty: lot.quantity,
        isExpired: lot.expiresOn !== null && lot.expiresOn < today,
      })),
      usedIn: (
        db
          .prepare(
            `SELECT DISTINCT p.id AS id, p.name AS name, m.id IS NOT NULL AS isMaterial
              FROM restaurant_recipe_line l
              JOIN restaurant_recipe r ON r.id = l.recipe_id AND r.deleted_at IS NULL
              JOIN product_product p ON p.id = r.product_id AND p.deleted_at IS NULL
              LEFT JOIN restaurant_material_profile m ON m.product_id = p.id
              WHERE l.material_id = ? AND l.deleted_at IS NULL ORDER BY p.name_sort`
          )
          .all(material) as { id: string; name: string; isMaterial: number }[]
      ).map((row) => ({ ...row, isMaterial: row.isMaterial === 1 })),
    };
  };

  return {
    ...bridge(MATERIAL, materialRecord(world)),
    ...operationTable(operations, "inventory", {
      "inventory.detail": operation({
        input: z.object({ material: id }),
        run: ({ material }) => detail(material),
      }),
      // How many materials stand where: the tabs' counts and the day's warning.
      "inventory.states": operation({
        input: nothing,
        run: () => {
          const { list } = materialRecord(world);
          return Object.fromEntries(
            STOCK_STATES.map(({ value }) => [
              value,
              list({
                search: "",
                filters: { state: [value], active: true },
                sort: { field: "name", direction: "asc" },
                offset: 0,
                limit: 1,
              }).total,
            ])
          );
        },
      }),
      "inventory.movements": operation({
        input: z.object({ material: id, ...page }),
        run: ({ limit, material, offset }) => {
          const { variant } = stockroom.material(material);
          const total = db
            .prepare(
              "SELECT COUNT(*) AS total FROM stock_movement WHERE variant_id = ?"
            )
            .get(variant) as { total: number };
          const rows = db
            .prepare(
              `SELECT m.id AS id, m.date AS date, m.created_at AS at, m.kind AS kind,
                  m.source_type AS source, m.direction * m.quantity AS qty, l.expires_on AS expiresOn,
                  COALESCE(NULLIF(m.note, ''), r.name, '') AS note, m.reverses_id IS NOT NULL AS isReversal,
                  EXISTS (SELECT 1 FROM stock_movement b WHERE b.reverses_id = m.id) AS isReversed
                FROM stock_movement m LEFT JOIN stock_lot l ON l.id = m.lot_id
                LEFT JOIN stock_reason r ON r.id = m.reason_id
                WHERE m.variant_id = ? ORDER BY m.created_at DESC, m.id DESC LIMIT ? OFFSET ?`
            )
            .all(variant, limit, offset) as (Pick<
            StockMovement,
            "at" | "date" | "expiresOn" | "id" | "note" | "qty"
          > & {
            kind: string;
            source: string;
            isReversal: number;
            isReversed: number;
          })[];
          return {
            ...total,
            rows: rows.map(
              ({
                isReversal,
                isReversed,
                kind,
                source,
                ...row
              }): StockMovement => {
                const label = KIND_LABELS[kind] ?? (LABELS[source] as string);
                return {
                  ...row,
                  label: isReversal === 1 ? `${label} (geri alındı)` : label,
                  canReverse:
                    source === HAND_SOURCE &&
                    isReversal === 0 &&
                    isReversed === 0,
                  isReversed: isReversed === 1,
                };
              }
            ),
          };
        },
      }),
      "inventory.reasons": operation({
        input: nothing,
        run: () =>
          stock.reasons
            .list("scrap")
            .filter(({ isActive }) => isActive)
            .map(({ id: reason, name }) => ({ id: reason, name })),
      }),
      "inventory.waste": operation({
        input: z.object({
          material: id,
          qty,
          reason: id,
          /** The lot it is of; default what goes out of date first. */
          lot: id.nullable().default(null),
          note,
        }),
        write: true,
        run: ({ lot, material, note: said, qty: gone, reason }) => {
          const item = stockroom.material(material);
          needBought(item);
          stockroom.takeOut({
            source: byHand(),
            material: item,
            qty: gone,
            date: clock.today(),
            kind: "scrap",
            lotId: lot,
            reasonId: reason,
            note: said,
          });
          return {};
        },
      }),
      "inventory.adjust": operation({
        input: z.object({
          material: id,
          /** How much there is. */
          stock: z.number().int().min(0).max(100_000_000_000),
          note,
        }),
        write: true,
        run: ({ material, note: said, stock: there }) => {
          const item = stockroom.material(material);
          needBought(item);
          const difference = there - stockroom.onHand(item);
          if (difference === 0)
            throw restaurantError(
              "CONFLICT",
              `Stok zaten ${qtyText(there, item.unit)}.`,
              "stock"
            );
          stockroom.correct({
            source: byHand(),
            material: item,
            qty: difference,
            date: clock.today(),
            note: said,
          });
          return {};
        },
      }),
      "inventory.entry.reverse": operation({
        input: z.object({ movement: id }),
        write: true,
        run: ({ movement }) => {
          const row = stock.movement(movement as never);
          if (row?.source?.type !== HAND_SOURCE)
            throw restaurantError(
              "WRONG_STATUS",
              "Bu hareket kendi kaydından geri alınır."
            );
          if (stock.reverse(row.source).length === 0)
            throw restaurantError(
              "WRONG_STATUS",
              "Bu hareket zaten geri alınmış."
            );
          return {};
        },
      }),
      "inventory.receive": operation({
        input: z.object({
          supplier: id.nullable().default(null),
          docNo: z.string().trim().max(60).default(""),
          date: day.optional(),
          note,
          pricesIncludeVat: z.boolean().default(false),
          tender: id.nullable().default(null),
          lines: z
            .array(
              z.object({
                material: id,
                pack: z.string().trim().min(1).nullable().default(null),
                qty,
                unitPrice: z.number().int().min(0).max(100_000_000_000),
                vatRate: z.number().int().min(0).max(ONE),
                expiresOn: day.nullable().default(null),
              })
            )
            .min(1, "En az bir malzeme ekleyin.")
            .max(300),
        }),
        write: true,
        run: ({ date = clock.today(), ...received }) => ({
          id: goods.receive({ ...received, date }),
        }),
      }),
      "inventory.goods": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          material: id.optional(),
          supplier: id.optional(),
          ...page,
        }),
        run: ({ limit, material, offset, search, supplier }) => {
          const found = searchClause(
            "COALESCE(c.search, '') || ' ' || g.doc_key",
            search
          );
          const from = `FROM restaurant_goods g LEFT JOIN party_contact c ON c.id = g.contact_id
            WHERE g.deleted_at IS NULL${found.sql === "" ? "" : ` AND ${found.sql}`}
            ${supplier === undefined ? "" : "AND g.contact_id = ?"}
            ${material === undefined ? "" : `AND EXISTS (SELECT 1 FROM restaurant_goods_line l WHERE l.goods_id = g.id AND l.material_id = ?)`}`;
          const params = [
            ...found.params,
            ...(supplier === undefined ? [] : [supplier]),
            ...(material === undefined ? [] : [material]),
          ];
          return {
            ...(db
              .prepare(`SELECT COUNT(*) AS total ${from}`)
              .get(...params) as { total: number }),
            rows: (
              db
                .prepare(
                  `SELECT g.id AS id, g.kind AS kind, c.name AS supplier, g.doc_no AS docNo, g.date AS date,
                    g.total AS total, g.reversed_at IS NOT NULL AS isReversed,
                    (SELECT COUNT(*) FROM restaurant_goods_line l WHERE l.goods_id = g.id) AS lines
                    ${from} ORDER BY g.date DESC, g.created_at DESC, g.id LIMIT ? OFFSET ?`
                )
                .all(...params, limit, offset) as (Omit<
                GoodsRowView,
                "isReversed"
              > & { isReversed: number })[]
            ).map((row): GoodsRowView => ({
              ...row,
              isReversed: row.isReversed === 1,
            })),
          };
        },
      }),
      "inventory.goods.detail": operation({
        input: z.object({ goods: id }),
        run: ({ goods: one }) => goods.detail(one),
      }),
      "inventory.goods.reverse": operation({
        input: z.object({ goods: id, reason: written }),
        write: true,
        run: ({ goods: one, reason }) => {
          goods.reverse(one, reason);
          return {};
        },
      }),
      "inventory.goods.return": operation({
        input: z.object({
          goods: id,
          lines: z
            .array(z.object({ line: id, qty }))
            .min(1, "İade edilecek malzemeyi seçin.")
            .max(300),
          note,
        }),
        write: true,
        run: ({ goods: one, lines, note: said }) => ({
          id: goods.sendBack(one, lines, said),
        }),
      }),
      "inventory.toBuy": operation({
        input: nothing,
        run: () => {
          const rows = db
            .prepare(
              `SELECT p.id AS id, p.name AS name, u.symbol AS unit, COALESCE(s.quantity, 0) AS stock,
                  o.min_qty AS critical, COALESCE((SELECT SUM(k.qty) FROM restaurant_consumption k
                    WHERE k.material_id = p.id AND k.at >= ?1), 0) AS weekly,
                  (SELECT g.contact_id FROM restaurant_goods_line l JOIN restaurant_goods g ON g.id = l.goods_id
                    WHERE l.material_id = p.id AND g.kind = 'receipt' AND g.reversed_at IS NULL
                      AND g.contact_id IS NOT NULL ORDER BY g.date DESC, g.created_at DESC LIMIT 1) AS supplierId
                FROM restaurant_material_profile f JOIN product_product p ON p.id = f.product_id
                JOIN product_unit u ON u.id = p.base_unit_id
                JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL
                JOIN stock_item_policy o ON o.variant_id = v.id AND o.deleted_at IS NULL
                LEFT JOIN stock_item_total s ON s.variant_id = v.id
                WHERE f.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'active'
                  AND COALESCE(s.quantity, 0) <= o.min_qty ORDER BY p.name_sort, p.id`
            )
            .all(`${addDays(clock.today(), -7)}T00:00:00.000Z`) as Omit<
            ToBuy,
            "amount" | "suggested" | "supplier"
          >[];
          const nameOf = db.prepare(
            "SELECT name FROM party_contact WHERE id = ?"
          );
          return rows.map((row): ToBuy => {
            // Up to the critical level again, and a week's use over it.
            const suggested =
              row.critical - row.stock + Math.max(row.weekly, 0);
            return {
              ...row,
              supplier:
                row.supplierId === null
                  ? null
                  : (nameOf.get(row.supplierId) as { name: string }).name,
              suggested,
              amount: stockroom.worth(stockroom.material(row.id), suggested),
            };
          });
        },
      }),
      "inventory.count.start": operation({
        input: nothing,
        write: true,
        run: () => ({ id: counts.start() }),
      }),
      "inventory.count.set": operation({
        input: z.object({
          count: id,
          material: id,
          counted: z.number().int().min(0).max(100_000_000_000).nullable(),
        }),
        write: true,
        run: ({ count, counted, material }) => {
          counts.set(count, material, counted);
          return counts.detail(count);
        },
      }),
      "inventory.count.post": operation({
        input: z.object({ count: id }),
        write: true,
        run: ({ count }) => {
          counts.post(count);
          return counts.detail(count);
        },
      }),
      "inventory.count.cancel": operation({
        input: z.object({ count: id }),
        write: true,
        run: ({ count }) => {
          counts.cancel(count);
          return {};
        },
      }),
      "inventory.count.reverse": operation({
        input: z.object({ count: id }),
        write: true,
        run: ({ count }) => {
          counts.reverse(count);
          return {};
        },
      }),
      "inventory.count.detail": operation({
        input: z.object({ count: id }),
        run: ({ count }) => counts.detail(count),
      }),
      "inventory.count.list": operation({
        input: z.object(page),
        run: counts.list,
      }),
    }),
  };
};

export { inventoryModule, materialRecord };
