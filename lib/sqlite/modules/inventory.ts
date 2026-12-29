import { newId, uniqueKey } from "@handijitcom/data";
import type { Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import { addDays } from "@handijitcom/date";
import type { ProductId, UnitId } from "@handijitcom/domain-product";
import type { Warehouse, WarehouseId } from "@handijitcom/domain-stock";
import { STOCK_MODULE } from "@handijitcom/domain-stock/sqlite";
import {
  PRODUCT_MODULE,
  productRecord,
} from "@handijitcom/domain-product/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  operation,
  operationTable,
  replaceChildren,
  searchClause,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  buyable,
  MATERIAL,
  omit,
  ONE,
  qtyText,
  restaurantError,
  STOCK_STATES,
  stockStateSql,
  WAREHOUSE,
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
import { accept, day, id, nothing, written } from "../input";
import { distinct } from "../names";
import { BACK_SOURCE, DISH_SOURCE } from "../recipes";
import { RESTAURANT_TABLE } from "../schema";
import { lessOnTheWay } from "../purchase-orders";
import { needBought, worthOf } from "../stockroom";
import type { Material } from "../stockroom";
import { createWork } from "../work";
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
  transfer_out: "Depodan çıkış",
  transfer_in: "Depoya giriş",
  opening: "Açılış stoğu",
};

type Pack = { readonly name: string; readonly factor: number };

const page = {
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(500).default(100),
};
const qty = z.number().int().positive("Miktarı yazın.").max(100_000_000_000);
const price4 = z.number().int().min(0).max(100_000_000_000);
/** What the supplier's invoice has beside the VAT worked out, a rate each. */
const vatCorrections = z
  .array(
    z.object({
      rate: z.number().int().min(0).max(ONE),
      difference: z.number().int().min(-1_000_000_000).max(1_000_000_000),
      base: z.number().int().min(0),
    })
  )
  .max(20)
  .default([]);
const note = z.string().trim().max(300).default("");
/** A depot; none is the material's own, or the first one. */
const warehouse = id.nullable().default(null);

/** The material's card: domain-product's, with what it is bought in and when it runs low. */
/** `inventory.warehouse` over domain-stock's depots: the first one stays. */
const warehouseRecord = ({
  data,
  services: { stock },
  stockroom,
}: RestaurantWorld): RecordService => {
  const { get, list } = tableView(data, {
    table: STOCK_MODULE.tables.find(
      ({ name }) => name === "stock_warehouse"
    ) as never,
    where: "t.virtual_kind IS NULL",
    select:
      () => `t.name AS name, t.status = 'active' AS active, t.sort = 0 AS is_main,
      COALESCE((SELECT SUM(value) FROM stock_summary WHERE warehouse_id = t.id), 0) AS value`,
    name: "t.sort, t.name_sort",
    search: "t.name_sort",
    sorts: { name: "t.name_sort" },
    filters: { active: "(t.status = 'active')" },
    read: ({ active, is_main }) => ({
      active: active === 1,
      is_main: is_main === 1,
    }),
  });
  const isKept = data.db.prepare(
    `SELECT 1 FROM restaurant_material_profile f JOIN product_product p ON p.id = f.product_id
      WHERE f.warehouse_id = ? AND f.deleted_at IS NULL AND p.deleted_at IS NULL`
  );
  const needFree = (warehouse: string): void => {
    if (warehouse === stockroom.main())
      throw restaurantError(
        "CONFLICT",
        "Ana depo kaldırılmaz; adını değiştirebilirsiniz."
      );
    if (isKept.get(warehouse) !== undefined)
      throw restaurantError(
        "CONFLICT",
        "Bu depoda tutulan malzeme var; önce malzemelerin deposunu değiştirin."
      );
  };
  const holds = data.db.prepare(
    "SELECT 1 FROM stock_summary WHERE warehouse_id = ? AND quantity <> 0"
  );
  const byName = (name: string): readonly string[] =>
    stock.warehouses
      .list()
      .filter((one) => uniqueKey(one.name) === uniqueKey(name))
      .map(({ id }) => id);
  return {
    get,
    list,
    // An imported material names its depot.
    find: (_field, value) => byName(value),
    save: ({ id: warehouse, values }, previous) => {
      const value = fieldOf(values, previous);
      const name = value("name") as string;
      if (byName(name).some((one) => one !== warehouse))
        throw restaurantError("CONFLICT", "Bu adla bir depo var.", "name");
      const active = value("active");
      if (warehouse !== null && active === false) {
        needFree(warehouse);
        if (holds.get(warehouse) !== undefined)
          throw restaurantError(
            "CONFLICT",
            "Depoda malzeme var; önce başka depoya aktarın."
          );
      }
      const saved = stock.warehouses.save({
        id: warehouse as WarehouseId | null,
        code:
          warehouse === null
            ? newId()
            : (stock.warehouses.get(warehouse as WarehouseId) as Warehouse)
                .code,
        name,
        status: active === false ? "passive" : "active",
      });
      return saved;
    },
    remove: ({ id: warehouse }) => {
      needFree(warehouse);
      stock.warehouses.remove(warehouse as WarehouseId);
    },
  };
};

const materialRecord = ({
  clock,
  data,
  purchases,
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
      JOIN restaurant_option_group g ON g.id = o.group_id AND g.deleted_at IS NULL
      WHERE d.material_id = ?1 AND d.deleted_at IS NULL LIMIT 1`
  );
  const openings = db.prepare(
    `SELECT m.source_id AS source FROM stock_movement m
      WHERE m.variant_id = ? AND m.kind = 'opening' AND m.reverses_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM stock_movement b WHERE b.reverses_id = m.id)`
  );
  const useOf = (material: string): string | undefined =>
    (usedIn.get(material) as { name: string } | undefined)?.name;
  const counted = db.prepare(
    `SELECT 1 FROM restaurant_count c CROSS JOIN restaurant_count_line l
        ON l.count_id = c.id AND l.material_id = ? AND l.deleted_at IS NULL
      WHERE c.status = 'open' AND c.deleted_at IS NULL LIMIT 1`
  );
  const state = (): string => stockStateSql(clock.today());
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
      f.warehouse_id AS warehouse, NULL AS opening, v.purchase_price AS purchase_price, t.vat_rate AS vat_rate, t.tracking = 'lot' AS expires,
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
    read: ({ id: material, variant, vat_rate }) => ({
      vat: products.vat.resolve(
        {
          id: material as ProductId,
          groupId: null,
          vatRate: vat_rate as Pct2 | null,
          exemptionCode: null,
        },
        "purchase"
      ),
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
          vatRate: (value("vat_rate") ?? null) as never,
          baseUnitId: unitId(value("unit") as string),
          trackStock: !isMade,
          tracking: expires ? "lot" : "none",
          expiryKind: expires ? "use_by" : "none",
          issueRule: "fefo",
        };
      },
      save: (material, { card: before, value }) => {
        const isMade = value("is_made") === true;
        const kept = (value("warehouse") ?? null) as string | null;
        replaceChildren(
          data,
          RESTAURANT_TABLE.material_profile,
          { product_id: material },
          [],
          [
            {
              is_made: isMade,
              warehouse_id:
                isMade || kept === null ? null : stockroom.place(kept),
            },
          ]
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
        const item = stockroom.material(material);
        const { variant } = item;
        const opening = (value("opening") ?? 0) as number;
        if (opening > 0) {
          if (before !== null || isMade)
            throw restaurantError(
              "INVALID",
              "Açılış stoğu yalnız yeni malzemede yazılır; bu malzemenin stoğunu “Stok düzelt” ile yazın.",
              "opening"
            );
          if (item.expires)
            throw restaurantError(
              "INVALID",
              "Son kullanma tarihi izlenen malzemenin eldeki miktarını mal kabul ile, tarihiyle yazın.",
              "opening"
            );
          stock.post({ type: HAND_SOURCE, id: newId() }, [
            {
              variantId: variant,
              warehouseId: item.warehouse,
              quantity: opening as Qty4,
              date: clock.today(),
              direction: 1,
              kind: "opening",
              unitCost: item.cost as Price4,
            },
          ]);
        }
        const warehouseId = stockroom.main();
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
      undoInsert: (material) => {
        const { variant } = stockroom.material(material);
        for (const { source } of openings.all(variant) as { source: string }[])
          stock.reverse({ type: HAND_SOURCE, id: source });
      },
    },
  });
  const { get, list } = view;
  const refuseUsed = (id: string): void => {
    const use = useOf(id);
    if (use !== undefined)
      throw restaurantError(
        "CONFLICT",
        `“${use}” reçetesinde kullanılıyor; önce reçeteden çıkarın ya da kullanımdan kaldırın.`
      );
    // What still comes or is still counted is written on the material when that is done.
    if (purchases.awaits(id))
      throw restaurantError(
        "CONFLICT",
        "Bu malzeme bekleyen bir tedarikçi siparişinde; önce siparişten çıkarın ya da siparişi kapatın."
      );
    if (counted.get(id) !== undefined)
      throw restaurantError(
        "CONFLICT",
        "Bu malzeme süren sayımda; önce sayımı bitirin ya da iptal edin."
      );
  };
  return {
    list,
    get,
    find: (_field, value) => byName(value),
    save: (save, previous) => card.save(save, previous),
    remove: (item) => {
      refuseUsed(item.id);
      card.remove(item);
    },
    restore: (item) => {
      card.restore(item);
      return get(item.id) as NonNullable<ReturnType<typeof get>>;
    },
    undoInsert: (item) => {
      refuseUsed(item.id);
      card.undoInsert(item);
    },
  };
};

/** What is at its critical level or under it, and how much of it to buy. */
const whatToBuy = ({
  clock,
  data: { db },
  purchases,
  stockroom,
}: RestaurantWorld): readonly ToBuy[] => {
  const rows = db
    .prepare(
      `SELECT p.id AS id, p.name AS name, u.symbol AS unit, COALESCE(s.quantity, 0) AS stock,
                  o.min_qty AS critical, COALESCE((SELECT SUM(k.qty) FROM restaurant_consumption k
                    WHERE k.material_id = p.id AND k.business_day_id IN
                      (SELECT d.id FROM restaurant_business_day d WHERE d.business_date >= ?1)), 0) AS weekly,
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
    .all(addDays(clock.today(), -7)) as Omit<
    ToBuy,
    "amount" | "ordered" | "suggested" | "supplier"
  >[];
  const nameOf = db.prepare("SELECT name FROM party_contact WHERE id = ?");
  const coming = purchases.onTheWay();
  return rows.map((row): ToBuy => {
    const ordered = coming.get(row.id) ?? 0;
    // Up to the critical level again, and a week's use over it.
    const suggested = buyable(lessOnTheWay(row, ordered), row.unit);
    return {
      ...row,
      ordered,
      supplier:
        row.supplierId === null
          ? null
          : (nameOf.get(row.supplierId) as { name: string }).name,
      suggested,
      amount: stockroom.worth(stockroom.material(row.id), suggested),
    };
  });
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
    purchases,
    recipes,
    services: { answered, stock },
    stockroom,
  } = world;
  const placeName = (warehouse: string): string =>
    (
      db
        .prepare("SELECT name FROM stock_warehouse WHERE id = ?")
        .get(warehouse) as {
        name: string;
      }
    ).name;
  /** The depot asked for, or the material's own. */
  const at = (item: Material, asked: string | null): WarehouseId =>
    asked === null ? item.warehouse : stockroom.place(asked);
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
        stock.policies.get(item.variant, stockroom.main())?.minQty ?? null,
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
        place: placeName(lot.warehouseId),
        placeId: lot.warehouseId,
      })),
      places: item.isMade
        ? []
        : stock.warehouses
            .list()
            .map(({ id: place, name, status }) => ({
              id: place,
              name,
              isActive: status === "active",
              qty: stockroom.onHand(item, place),
            }))
            .filter(({ isActive, qty: there }) => isActive || there !== 0)
            .map((row) => omit(row, "isActive"))
            .toSorted(
              (one, other) =>
                Number(other.id === item.warehouse) -
                Number(one.id === item.warehouse)
            ),
      usedIn: (
        db
          .prepare(
            `SELECT DISTINCT p.id AS id, p.name AS name, m.id IS NOT NULL AS isMaterial
              FROM restaurant_recipe_line l
              JOIN restaurant_recipe r ON r.id = l.recipe_id AND r.deleted_at IS NULL
              JOIN product_product p ON p.id = r.product_id AND p.deleted_at IS NULL
              LEFT JOIN restaurant_material_profile m ON m.product_id = p.id AND m.deleted_at IS NULL
              WHERE l.material_id = ? AND l.deleted_at IS NULL ORDER BY p.name_sort`
          )
          .all(material) as { id: string; name: string; isMaterial: number }[]
      ).map((row) => ({ ...row, isMaterial: row.isMaterial === 1 })),
    };
  };

  return {
    ...bridge(WAREHOUSE, warehouseRecord(world)),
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
                  m.source_type AS source, m.direction * m.quantity AS qty, l.expires_on AS expiresOn, w.name AS place,
                  COALESCE(NULLIF(m.note, ''), r.name, '') AS note, m.reverses_id IS NOT NULL AS isReversal,
                  EXISTS (SELECT 1 FROM stock_movement b WHERE b.reverses_id = m.id) AS isReversed
                FROM stock_movement m JOIN stock_warehouse w ON w.id = m.warehouse_id
                LEFT JOIN stock_lot l ON l.id = m.lot_id
                LEFT JOIN stock_reason r ON r.id = m.reason_id
                WHERE m.variant_id = ? ORDER BY m.created_at DESC, m.id DESC LIMIT ? OFFSET ?`
            )
            .all(variant, limit, offset) as (Pick<
            StockMovement,
            "at" | "date" | "expiresOn" | "id" | "note" | "place" | "qty"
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
          warehouse,
          note,
        }),
        write: true,
        run: ({ lot, material, note: said, qty: gone, reason, ...asked }) => {
          const item = stockroom.material(material);
          needBought(item);
          stockroom.takeOut({
            source: byHand(),
            material: item,
            qty: gone,
            date: clock.today(),
            kind: "scrap",
            warehouse: at(item, asked.warehouse),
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
          warehouse,
          note,
        }),
        write: true,
        run: ({ material, note: said, stock: there, ...asked }) => {
          const item = stockroom.material(material);
          needBought(item);
          const place = at(item, asked.warehouse);
          const difference = there - stockroom.onHand(item, place);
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
            warehouse: place,
            note: said,
          });
          return {};
        },
      }),
      "inventory.transfer": operation({
        input: z.object({
          material: id,
          from: id,
          to: id,
          qty,
          /** The lot that is carried; default what goes out of date first. */
          lot: id.nullable().default(null),
          note,
        }),
        write: true,
        run: ({ from, lot, material, note: said, qty: carried, to }) => {
          const item = stockroom.material(material);
          needBought(item);
          const into = stockroom.place(to, "to");
          if (stockroom.place(from, "from") === into)
            throw restaurantError(
              "INVALID",
              "Çıkış ve giriş deposu aynı olamaz.",
              "to"
            );
          stockroom.move({
            source: byHand(),
            material: item,
            qty: carried,
            date: clock.today(),
            warehouse: from as WarehouseId,
            to: into,
            lotId: lot,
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
          vatCorrections,
          warehouse,
          order: id.nullable().default(null),
          tender: id.nullable().default(null),
          lines: z
            .array(
              z.object({
                material: id,
                pack: z.string().trim().min(1).nullable().default(null),
                qty,
                unitPrice: price4,
                vatRate: z.number().int().min(0).max(ONE),
                expiresOn: day.nullable().default(null),
                orderLine: id.nullable().default(null),
              })
            )
            .min(1, "En az bir malzeme ekleyin.")
            .max(300),
          accept,
        }),
        write: true,
        run: ({ accept: yes, date = clock.today(), ...received }) => ({
          id: answered(yes, () => goods.receive({ ...received, date })),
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
          const rows = db
            .prepare(
              `SELECT g.id AS id, g.kind AS kind, c.name AS supplier, g.doc_no AS docNo, g.date AS date,
                g.total AS total, g.reversed_at IS NOT NULL AS isReversed
                ${from} ORDER BY g.date DESC, g.created_at DESC, g.id LIMIT ? OFFSET ?`
            )
            .all(...params, limit, offset) as (Omit<
            GoodsRowView,
            "isReversed" | "work"
          > & { isReversed: number })[];
          const work = createWork({ db }, "goods")(rows.map((row) => row.id));
          return {
            ...(db
              .prepare(`SELECT COUNT(*) AS total ${from}`)
              .get(...params) as { total: number }),
            rows: rows.map((row): GoodsRowView => ({
              ...row,
              work: work(row.id),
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
      "inventory.orders": operation({
        input: z.object({ search: z.string().max(200).default(""), ...page }),
        run: (asked) => purchases.list(asked),
      }),
      "inventory.order.detail": operation({
        input: z.object({ order: id }),
        run: ({ order }) => purchases.detail(order),
      }),
      "inventory.order.save": operation({
        input: z.object({
          /** The draft that is written over; none is a new one. */
          draft: z
            .object({ id, version: z.number().int() })
            .nullable()
            .default(null),
          supplier: z
            .string({ error: "Tedarikçiyi seçin." })
            .min(1, "Tedarikçiyi seçin."),
          deliveryDate: day.nullable().default(null),
          note,
          vatCorrections,
          lines: z
            .array(
              z.object({
                material: id,
                pack: z.string().trim().min(1).nullable().default(null),
                qty,
                unitPrice: price4,
                vatRate: z.number().int().min(0).max(ONE),
              })
            )
            .min(1, "En az bir malzeme ekleyin.")
            .max(300),
        }),
        write: true,
        run: ({ draft, ...asked }) => ({ id: purchases.save(draft, asked) }),
      }),
      "inventory.order.fromList": operation({
        input: z.object({
          rows: z
            .array(z.object({ material: id, supplier: id, qty }))
            .min(1, "Sipariş edilecek malzemeyi seçin.")
            .max(1_000),
        }),
        write: true,
        run: ({ rows }) => ({ orders: purchases.draftFrom(rows) }),
      }),
      "inventory.order.remove": operation({
        input: z.object({ order: id, version: z.number().int() }),
        write: true,
        run: ({ order, version }) => {
          purchases.remove(order, version);
          return {};
        },
      }),
      "inventory.order.give": operation({
        input: z.object({ order: id, version: z.number().int() }),
        write: true,
        run: ({ order, version }) => {
          purchases.give(order, version);
          return purchases.detail(order);
        },
      }),
      "inventory.order.cancel": operation({
        input: z.object({ order: id, reason: written }),
        write: true,
        run: ({ order, reason }) => {
          purchases.cancel(order, reason);
          return {};
        },
      }),
      "inventory.order.close": operation({
        input: z.object({ order: id }),
        write: true,
        run: ({ order }) => {
          purchases.close(order);
          return {};
        },
      }),
      "inventory.order.reopen": operation({
        input: z.object({ order: id }),
        write: true,
        run: ({ order }) => {
          purchases.reopen(order);
          return {};
        },
      }),
      "inventory.toBuy": operation({
        input: nothing,
        run: () => whatToBuy(world),
      }),
      "inventory.count.start": operation({
        input: z.object({ warehouse }).optional(),
        write: true,
        run: (asked) => ({ id: counts.start(asked?.warehouse ?? null) }),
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

export { inventoryModule, materialRecord, whatToBuy };
