import {
  defineReport,
  labelSql,
  periodDays,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";

import { STOCK_STATES } from "../stock";
import { BY_DAY, inUnit, money, rowsSource } from "./common";
import type { ReportPorts, Term } from "./common";

/** Where a material `f` with its variant `v` stands, on a day. */
const stockStateSql = (
  day: string
): string => `CASE WHEN f.is_made = 1 THEN 'made'
    WHEN EXISTS (SELECT 1 FROM stock_balance b JOIN stock_lot l ON l.id = b.lot_key
      WHERE b.variant_id = v.id AND b.quantity > 0 AND l.expires_on < '${day}') THEN 'expired'
    WHEN COALESCE(s.quantity, 0) <= 0 AND (o.min_qty IS NOT NULL OR EXISTS (
      SELECT 1 FROM stock_movement m WHERE m.variant_id = v.id)) THEN 'out'
    WHEN COALESCE(s.quantity, 0) <= o.min_qty THEN 'critical' ELSE 'enough' END`;

/** What is there of each material, what it is worth and the day it is good until (R07). */
const stock = ({ today }: Pick<ReportPorts, "today">): ReportDefinition =>
  defineReport({
    id: "stock",
    group: "inventory",
    title: "Stok durumu",
    description:
      "Malzemelerin bugünkü miktarı, değeri, kritik seviyesi ve ilk dolacak son kullanma tarihi.",
    keywords: "malzeme kritik azalan depo son kullanma skt envanter",
    source: () => ({
      sql: `SELECT id, name, name_sort, unit, quantity, min_qty, expires_on, state, value,
          ${labelSql("state", STOCK_STATES)} AS state_name
        FROM (SELECT p.id AS id, p.name AS name, p.name_sort AS name_sort, u.symbol AS unit, COALESCE(s.quantity, 0) AS quantity,
            o.min_qty AS min_qty, COALESCE(s.value, 0) AS value, ${stockStateSql(today())} AS state,
            (SELECT MIN(l.expires_on) FROM stock_balance b JOIN stock_lot l ON l.id = b.lot_key
              WHERE b.variant_id = v.id AND b.quantity > 0) AS expires_on
          FROM restaurant_material_profile f JOIN product_product p ON p.id = f.product_id
          JOIN product_unit u ON u.id = p.base_unit_id
          JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL
          LEFT JOIN stock_item_total s ON s.variant_id = v.id
          LEFT JOIN stock_item_policy o ON o.variant_id = v.id AND o.deleted_at IS NULL
          WHERE f.is_made = 0 AND f.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'active')`,
    }),
    rowKey: "id",
    fields: ["state", "unit"],
    columns: [
      reportColumn.text("name", "Malzeme", { sort: "name_sort", width: 32 }),
      reportColumn.text("state_name", "Durum"),
      inUnit("quantity", "Miktar"),
      inUnit("min_qty", "Kritik seviye"),
      reportColumn.day("expires_on", "Son kullanma"),
      money("value", "Değer (KDV hariç)"),
    ],
    filters: [
      reportFilter.choice("state", "Durum", {
        column: "state",
        options: STOCK_STATES.filter(({ value }) => value !== "made"),
      }),
    ],
    groupings: [
      { key: "state", label: "Duruma göre", columns: ["state_name"] },
    ],
    sort: { key: "name", direction: "asc" },
  });

/** What each portion costs by its recipe, against its price (R08). */
const recipeCosts = ({
  dishCosts,
}: Pick<ReportPorts, "dishCosts">): ReportDefinition =>
  defineReport({
    id: "recipe-costs",
    group: "recipes",
    title: "Reçete maliyeti ve kâr",
    description:
      "Her porsiyonun bugünkü malzeme maliyeti, KDV hariç fiyatı ve malzemenin payı.",
    keywords: "maliyet kâr oran food cost yemek",
    source: rowsSource(
      [
        "id",
        "name",
        "portion",
        "group",
        "price",
        "net",
        "cost",
        "profit",
        "ratio",
      ],
      dishCosts
    ),
    rowKey: "id",
    columns: [
      reportColumn.text("name", "Ürün", { width: 32 }),
      reportColumn.text("portion", "Porsiyon"),
      reportColumn.text("group", "Grup", { width: 20 }),
      money("price", "Fiyat (KDV dahil)", { total: undefined }),
      money("net", "Fiyat (KDV hariç)", { total: undefined }),
      money("cost", "Malzeme", { total: undefined }),
      money("profit", "Kalan", { total: undefined }),
      { key: "ratio", label: "Malzemenin payı", kind: "pct", sort: true },
    ],
    filters: [{ key: "name", label: "Ürün", type: "search", column: "name" }],
    sort: { key: "ratio", direction: "desc" },
  });

/** What the recipes say was used, against what is really gone (R09). */
const variance = ({
  variance: rows,
}: Pick<ReportPorts, "variance">): ReportDefinition =>
  defineReport({
    id: "variance",
    group: "recipes",
    title: "Tüketim farkı",
    description:
      "Reçetelere göre kullanılması gereken malzeme, yazılan fire ve sayımda eksik çıkan.",
    keywords: "kuramsal fiili fire sayım eksik kayıp",
    source: rowsSource(
      ["id", "name", "unit", "planned", "waste", "missing", "actual", "value"],
      (values) => rows(...periodDays(values))
    ),
    rowKey: "id",
    fields: ["unit"],
    columns: [
      reportColumn.text("name", "Malzeme", { width: 32 }),
      inUnit("planned", "Reçeteye göre"),
      inUnit("waste", "Fire"),
      inUnit("missing", "Sayımda eksik"),
      inUnit("actual", "Toplam giden"),
      money("value", "Eksiğin değeri"),
    ],
    filters: [reportFilter.sourcePeriod()],
    sort: { key: "value", direction: "desc" },
  });

/** What the stamp cards gave away, and what it cost (R14). */
const gifts = (term: Term): ReportDefinition =>
  defineReport({
    id: "gifts",
    group: "loyalty",
    title: "Damga ve ödüller",
    description:
      "Verilen damgalar, dolan kartların ödülleri, ödülün fiyatı ve malzeme maliyeti.",
    keywords: "damga kart sadakat hediye bedava kahve",
    source: `SELECT s.id AS id, b.business_date AS day, r.name AS rule, c.name AS contact,
        CASE WHEN s.kind IN ('earned', 'taken_back') THEN s.delta ELSE 0 END AS stamps,
        CASE s.kind WHEN 'spent' THEN 1 WHEN 'given_back' THEN -1 ELSE 0 END AS gifts,
        CASE s.kind WHEN 'spent' THEN l.amount WHEN 'given_back' THEN -l.amount ELSE 0 END AS worth,
        CASE s.kind WHEN 'spent' THEN (SELECT SUM(k.cost) FROM restaurant_consumption k
          WHERE k.order_line_id = l.id AND k.business_day_id = b.id) END AS cost
      FROM restaurant_stamp s JOIN restaurant_stamp_rule r ON r.id = s.rule_id
      JOIN party_contact c ON c.id = s.contact_id
      JOIN restaurant_business_day b ON b.id = s.business_day_id
      LEFT JOIN restaurant_order_line l ON l.id = s.line_id`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.text("rule", term("stampRule"), { width: 26 }),
      reportColumn.text("contact", term("contact"), { width: 26 }),
      reportColumn.integer("stamps", "Damga", "sum"),
      reportColumn.integer("gifts", "Ödül", "sum"),
      money("worth", "Ödülün fiyatı"),
      money("cost", "Malzeme"),
    ],
    filters: [reportFilter.period("day", { default: "month" })],
    groupings: [
      { key: "rule", label: "Karta göre", columns: ["rule"] },
      { key: "contact", label: "Müşteriye göre", columns: ["contact"] },
      BY_DAY,
    ],
    defaultGrouping: "rule",
    sort: { key: "day", direction: "desc" },
  });

export { gifts, recipeCosts, stock, stockStateSql, variance };
