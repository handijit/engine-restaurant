import {
  defineReport,
  labelSql,
  periodDays,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";

import { ORDER_KINDS } from "../orders";
import { AUDIT_ACTIONS } from "../reasons";
import {
  BY_DAY,
  hourSql,
  IS_SALE,
  LINE_NET,
  LINE_TOTAL,
  LIVE_LINES,
  money,
  orderNo,
  PAID_ORDERS,
  quantity,
  staffFilter,
} from "./common";
import type { Term } from "./common";

const KIND_LABEL = labelSql("o.kind", ORDER_KINDS);
/** What is asked about in the R04 report: what lowers a bill, or passes a rule. */
const LISTED_ACTIONS = AUDIT_ACTIONS.filter(
  ({ value }) => !["merge", "move_lines", "move_table"].includes(value)
);

/** The sales of every day, by the hour and by how they were served (R01). */
const dailySales = (term: Term): ReportDefinition =>
  defineReport({
    id: "daily-sales",
    group: "billing",
    title: "Günlük satış",
    description:
      "Her günün satışı, saatine ve servis biçimine göre. İadeler yapıldıkları günde düşer.",
    keywords: "ciro kazanç saat kanal gün",
    source: (values) => ({
      sql: `SELECT o.id AS id, b.business_date AS day, ${hourSql("o.opened_at")} AS hour,
          ${KIND_LABEL} AS kind, ${IS_SALE} AS orders,
          CASE WHEN ${IS_SALE} THEN COALESCE(o.guests, 0) ELSE 0 END AS guests,
          SUM(${LINE_TOTAL}) AS total, SUM((${LINE_TOTAL}) - ${LINE_NET}) AS vat,
          SUM(CASE WHEN ${IS_SALE} AND l.is_comp = 0 THEN l.discount ELSE 0 END) AS discount
        FROM ${PAID_ORDERS} JOIN ${LIVE_LINES}
        WHERE b.business_date BETWEEN ? AND ? GROUP BY o.id`,
      params: [...periodDays(values)],
    }),
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.text("hour", "Saat"),
      reportColumn.text("kind", "Servis"),
      reportColumn.integer("orders", term("order"), "sum"),
      reportColumn.integer("guests", "Kişi", "sum"),
      money("discount", "İndirim"),
      money("vat", "KDV"),
      money("total", "Satış (KDV dahil)"),
    ],
    filters: [reportFilter.sourcePeriod()],
    groupings: [
      BY_DAY,
      { key: "hour", label: "Saate göre", columns: ["hour"] },
      { key: "kind", label: "Servise göre", columns: ["kind"] },
    ],
    defaultGrouping: "day",
    sort: { key: "day", direction: "desc" },
  });

/** What the days were paid with (R01). */
const payments = defineReport({
  id: "payments",
  group: "billing",
  title: "Ödeme türleri",
  description:
    "Alınan ve geri verilen ödemeler, ödeme türüne göre. Bahşiş satışa girmez.",
  keywords: "nakit kart yemek kartı veresiye havale bahşiş",
  // The order's number is looked up for the rows that show it; the sums need neither it nor the row.
  source: `SELECT y.id AS id, b.business_date AS day, t.name AS tender,
      (SELECT o.no FROM restaurant_order o WHERE o.id = y.order_id) AS number,
      y.amount AS amount, y.tip AS tip, y.amount + y.tip AS total
    FROM restaurant_business_day b CROSS JOIN restaurant_payment y ON y.business_day_id = b.id
    JOIN restaurant_tender t ON t.id = y.tender_id`,
  rowKey: "id",
  columns: [
    reportColumn.day("day", "Gün"),
    reportColumn.text("tender", "Ödeme türü", { width: 24 }),
    orderNo("No"),
    money("amount", "Satış ödemesi"),
    money("tip", "Bahşiş"),
    money("total", "Toplam"),
  ],
  filters: [reportFilter.period("day", { default: "month" })],
  groupings: [
    { key: "tender", label: "Ödeme türüne göre", columns: ["tender"] },
    {
      key: "day",
      label: "Güne ve türe göre",
      columns: ["day", "tender"],
    },
  ],
  defaultGrouping: "tender",
  sort: { key: "day", direction: "desc" },
});

/**
 * What was sold of each dish, and what its materials cost (R02). What a dish given back later puts
 * back is of the day it came back on.
 */
const dishes = defineReport({
  id: "dishes",
  group: "billing",
  title: "Ürün ve grup satışı",
  description:
    "Satılan ürünler ve malzeme maliyeti. Reçetesi olmayan ürünün maliyeti boştur.",
  keywords: "en çok satan en az satan yemek içecek porsiyon kâr",
  source: (values) => ({
    sql: `SELECT *, net - cost AS profit FROM (
        SELECT COALESCE(s.product_id, '') || s.portion AS id, COALESCE(p.name, s.name) AS name, s.portion AS portion,
          COALESCE(g.name, '–') AS group_name, s.qty AS qty, s.given AS given, s.total AS total, s.net AS net, c.cost AS cost
        FROM (SELECT l.product_id AS product_id, l.portion AS portion, MAX(l.name) AS name,
            SUM(CASE l.is_comp WHEN 1 THEN 0 ELSE l.qty END) AS qty,
            SUM(CASE l.is_comp WHEN 1 THEN l.qty ELSE 0 END) AS given,
            SUM(${LINE_TOTAL}) AS total, SUM(${LINE_NET}) AS net
          FROM ${PAID_ORDERS} JOIN ${LIVE_LINES}
          WHERE b.business_date BETWEEN ? AND ? GROUP BY l.product_id, l.portion) s
        LEFT JOIN (SELECT l.product_id AS product_id, l.portion AS portion, SUM(k.cost) AS cost
          FROM restaurant_business_day b CROSS JOIN restaurant_consumption k ON k.business_day_id = b.id
          JOIN restaurant_order_line l ON l.id = k.order_line_id AND l.deleted_at IS NULL
          JOIN restaurant_order o ON o.id = l.order_id AND o.status = 'paid' AND o.deleted_at IS NULL
          WHERE b.business_date BETWEEN ? AND ? GROUP BY l.product_id, l.portion) c
          ON c.product_id = s.product_id AND c.portion = s.portion
        LEFT JOIN product_product p ON p.id = s.product_id LEFT JOIN product_group g ON g.id = p.group_id)`,
    params: [...periodDays(values), ...periodDays(values)],
  }),
  rowKey: "id",
  columns: [
    reportColumn.text("name", "Ürün", { width: 32 }),
    reportColumn.text("portion", "Porsiyon"),
    reportColumn.text("group_name", "Grup", { width: 20 }),
    quantity("qty", "Satılan", { total: "sum" }),
    quantity("given", "İkram", { total: "sum" }),
    money("total", "Satış (KDV dahil)"),
    money("net", "Satış (KDV hariç)"),
    money("cost", "Malzeme"),
    money("profit", "Kalan"),
  ],
  filters: [
    reportFilter.sourcePeriod(),
    { key: "name", label: "Ürün", type: "search", column: "name" },
  ],
  groupings: [
    { key: "group", label: "Gruba göre", columns: ["group_name"] },
    { key: "name", label: "Porsiyonları toplayarak", columns: ["name"] },
  ],
  sort: { key: "total", direction: "desc" },
});

/** What lowered a bill or passed a rule, and why (R04). */
const exceptions = (term: Term): ReportDefinition =>
  defineReport({
    id: "exceptions",
    group: "orders",
    title: "İptal, ikram ve indirimler",
    description:
      "İptal, ikram, indirim, iade, fiyat değişikliği, bölge dışı teslimat ve sınır aşımları; nedeniyle.",
    keywords: "gerekçe neden iade zayi fiyat değiştirme çekmece veresiye limit",
    source: `SELECT a.id AS id, b.business_date AS day, ${hourSql("a.at")} AS hour,
        ${labelSql("a.action", LISTED_ACTIONS)} AS kind, a.action AS action, o.no AS number,
        COALESCE(l.name, '') AS dish, a.reason AS reason, a.note AS note, a.staff_id AS staff_id,
        COALESCE(e.name, '–') AS staff, a.amount AS amount
      FROM restaurant_audit_event a LEFT JOIN restaurant_business_day b ON b.id = a.business_day_id
      LEFT JOIN restaurant_order o ON o.id = a.order_id
      LEFT JOIN restaurant_order_line l ON l.id = a.line_id
      LEFT JOIN employee_staff e ON e.id = a.staff_id
      WHERE a.action IN (${LISTED_ACTIONS.map(({ value }) => `'${value}'`).join()})`,
    rowKey: "id",
    fields: ["action", "staff_id"],
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.text("hour", "Saat"),
      orderNo("No"),
      reportColumn.text("kind", "İşlem"),
      reportColumn.text("dish", "Ürün", { width: 26 }),
      reportColumn.text("reason", "Neden", { width: 24 }),
      reportColumn.text("note", "Açıklama", { width: 26 }),
      reportColumn.text("staff", term("waiter")),
      money("amount", "Tutar"),
    ],
    filters: [
      reportFilter.period("day", { default: "month" }),
      reportFilter.choice("action", "İşlem", {
        column: "action",
        options: LISTED_ACTIONS,
      }),
      staffFilter(term("waiter")),
    ],
    groupings: [
      { key: "kind", label: "İşleme göre", columns: ["kind"] },
      {
        key: "reason",
        label: "İşleme ve nedene göre",
        columns: ["kind", "reason"],
      },
      {
        key: "staff",
        label: "Çalışana göre",
        columns: ["staff", "kind"],
      },
    ],
    sort: { key: "day", direction: "desc" },
  });

/**
 * What the campaigns took off, and what was sold with them (R13). Opened over every day, it reads the
 * orders and the campaigns' lines from their indexes alone; without the names SQLite reads the wide
 * rows of every order and line ever sold.
 */
const campaigns = (term: Term): ReportDefinition =>
  defineReport({
    id: "campaigns",
    group: "pricing",
    title: "Kampanya etkisi",
    description:
      "Her kampanyayla satılan ürünler, kampanyanın indirdiği tutar ve kalan satış.",
    keywords: "indirim mutlu saat iki al bir öde",
    source: `SELECT l.id AS id, b.business_date AS day, l.campaign AS campaign, l.name AS dish, o.no AS number,
        l.qty AS qty, l.amount AS listed, l.campaign_amount AS taken, ${LINE_TOTAL} AS total
      FROM restaurant_business_day b CROSS JOIN restaurant_order o INDEXED BY restaurant_order_i1_idx
        ON o.status = 'paid' AND o.business_day_id = b.id AND o.deleted_at IS NULL
      JOIN restaurant_order_line l INDEXED BY restaurant_order_line_campaign_idx
        ON l.order_id = o.id AND l.deleted_at IS NULL WHERE l.campaign_amount <> 0`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      orderNo(term("order")),
      reportColumn.text("campaign", "Kampanya", { width: 26 }),
      reportColumn.text("dish", "Ürün", { width: 26 }),
      quantity("qty", "Miktar", { total: "sum" }),
      money("listed", "Kampanyasız tutar"),
      money("taken", "Kampanya indirimi"),
      money("total", "Satış"),
    ],
    filters: [reportFilter.period("day", { default: "month" })],
    groupings: [
      {
        key: "campaign",
        label: "Kampanyaya göre",
        columns: ["campaign"],
      },
      {
        key: "dish",
        label: "Kampanya ve ürüne göre",
        columns: ["campaign", "dish"],
      },
    ],
    defaultGrouping: "campaign",
    sort: { key: "day", direction: "desc" },
  });

export { campaigns, dailySales, dishes, exceptions, payments };
