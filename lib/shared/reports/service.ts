import {
  defineReport,
  labelSql,
  periodDays,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";

import { TIP_RULES } from "../billing";
import { ORDER_KINDS } from "../orders";
import { RESERVATION_STATUSES } from "../reservations";
import {
  BY_DAY,
  IS_SALE,
  LINE_TOTAL,
  LIVE_LINES,
  minutesSql,
  money,
  orderNo,
  PAID_ORDERS,
  staffFilter,
} from "./common";
import type { Term } from "./common";

const LATE = "d.due_at IS NOT NULL AND d.delivered_at > d.due_at";
const AWAY = minutesSql("d.out_at", "d.delivered_at");
const DELIVERED = `restaurant_delivery d JOIN restaurant_order o ON o.id = d.order_id
  JOIN restaurant_business_day b ON b.id = o.business_day_id
  LEFT JOIN restaurant_delivery_zone z ON z.id = d.zone_id
  LEFT JOIN employee_staff e ON e.id = d.courier_id
  WHERE d.status = 'delivered' AND d.deleted_at IS NULL AND o.kind = 'delivery' AND o.deleted_at IS NULL`;
/** What the order `o` came to, whatever it was paid with. */
const ORDER_TOTAL = `COALESCE((SELECT SUM(${LINE_TOTAL}) FROM restaurant_order_line l
  WHERE l.order_id = o.id AND l.deleted_at IS NULL), 0)`;

/** Each waiter's orders, sales and tips (R03). */
const waiters = (term: Term): ReportDefinition =>
  defineReport({
    id: "waiters",
    group: "staff",
    title: `${term("waiter")} performansı`,
    description: `Her çalışanın ${term("order.plural").toLocaleLowerCase("tr")}, satışı, ikram ve indirimleri.`,
    keywords: "garson satış personel prim bahşiş",
    source: (values) => ({
      sql: `SELECT *, CASE orders WHEN 0 THEN NULL ELSE CAST(ROUND(total * 1.0 / orders) AS INTEGER) END AS average FROM (
          SELECT COALESCE(o.waiter_id, '') AS id, COALESCE(e.name, 'Seçilmemiş') AS staff,
            SUM(${IS_SALE}) AS orders, SUM(CASE WHEN ${IS_SALE} THEN COALESCE(o.guests, 0) ELSE 0 END) AS guests,
            SUM((SELECT SUM(${LINE_TOTAL}) FROM restaurant_order_line l WHERE l.order_id = o.id AND l.deleted_at IS NULL)) AS total,
            SUM((SELECT SUM(l.amount) FROM restaurant_order_line l
              WHERE l.order_id = o.id AND l.is_comp = 1 AND l.deleted_at IS NULL)) AS given,
            SUM((SELECT SUM(l.discount - l.campaign_amount) FROM restaurant_order_line l
              WHERE l.order_id = o.id AND l.is_comp = 0 AND l.deleted_at IS NULL)) AS discount,
            SUM((SELECT SUM(y.tip) FROM restaurant_payment y WHERE y.order_id = o.id)) AS tips
          FROM ${PAID_ORDERS} LEFT JOIN employee_staff e ON e.id = o.waiter_id
          WHERE b.business_date BETWEEN ? AND ? GROUP BY 1)`,
      params: [...periodDays(values)],
    }),
    rowKey: "id",
    columns: [
      reportColumn.text("staff", term("waiter"), { width: 26 }),
      reportColumn.integer("orders", term("order"), "sum"),
      reportColumn.integer("guests", "Kişi", "sum"),
      money("average", `Ortalama ${term("order").toLocaleLowerCase("tr")}`, {
        total: undefined,
      }),
      money("given", "İkram"),
      money("discount", "Elle indirim"),
      money("tips", "Bahşiş"),
      money("total", "Satış"),
    ],
    filters: [reportFilter.sourcePeriod()],
    sort: { key: "total", direction: "desc" },
  });

/** Who got what of the tips (R17). */
const tips = defineReport({
  id: "tips",
  group: "staff",
  title: "Bahşiş dağıtımı",
  description:
    "Dağıtılan bahşişler, kişi ve güne göre. Geri alınan dağıtım sayılmaz.",
  keywords: "bahşiş personel pay",
  source: `SELECT s.id AS id, b.business_date AS day, e.name AS staff, s.staff_id AS staff_id,
      ${labelSql("s.rule", TIP_RULES)} AS rule, s.amount AS amount
    FROM restaurant_tip_share s JOIN restaurant_business_day b ON b.id = s.business_day_id
    JOIN employee_staff e ON e.id = s.staff_id
    WHERE s.reverses_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM restaurant_tip_share r WHERE r.reverses_id = s.id)`,
  rowKey: "id",
  fields: ["staff_id"],
  columns: [
    reportColumn.day("day", "Gün"),
    reportColumn.text("staff", "Çalışan", { width: 26 }),
    reportColumn.text("rule", "Dağıtım", { width: 24 }),
    money("amount", "Tutar"),
  ],
  filters: [
    reportFilter.period("day", { default: "month" }),
    staffFilter("Çalışan"),
  ],
  groupings: [
    { key: "staff", label: "Kişiye göre", columns: ["staff"] },
    BY_DAY,
  ],
  sort: { key: "day", direction: "desc" },
});

/** Every packet that arrived: how long it was on its way and when it was awaited (R05). */
const deliveries = (term: Term): ReportDefinition =>
  defineReport({
    id: "deliveries",
    group: "delivery",
    title: "Paket servis",
    description: "Teslim edilen paketler; bölgesi, kuryesi, süresi ve tutarı.",
    keywords: "kurye bölge mahalle teslimat gecikme",
    source: `SELECT d.id AS id, b.business_date AS day, o.no AS number, COALESCE(z.name, 'Bölge dışı') AS zone,
        COALESCE(e.name, '–') AS courier, d.courier_id AS staff_id, 1 AS count,
        ${minutesSql("o.opened_at", "d.out_at")} AS preparing, ${AWAY} AS away, (${LATE}) AS late,
        ${ORDER_TOTAL} AS total
      FROM ${DELIVERED}`,
    rowKey: "id",
    fields: ["staff_id"],
    columns: [
      reportColumn.day("day", "Gün"),
      orderNo("No"),
      reportColumn.text("zone", term("zone"), { width: 22 }),
      reportColumn.text("courier", "Kurye", { width: 22 }),
      reportColumn.count("Paket"),
      reportColumn.integer("preparing", "Çıkana kadar en uzun (dk)", "max"),
      reportColumn.integer("away", "Yolda en uzun (dk)", "max"),
      reportColumn.integer("late", "Geciken", "sum"),
      money("total", "Tutar"),
    ],
    filters: [
      reportFilter.period("day", { default: "month" }),
      staffFilter("Kurye"),
    ],
    groupings: [
      { key: "zone", label: "Bölgeye göre", columns: ["zone"] },
      { key: "courier", label: "Kuryeye göre", columns: ["courier"] },
      BY_DAY,
    ],
    sort: { key: "day", direction: "desc" },
  });

/** Where the orders came from, and what the way they were paid costs (R06). */
const channels = (term: Term): ReportDefinition =>
  defineReport({
    id: "channels",
    group: "delivery",
    title: "Sipariş kanalları",
    description:
      "Telefon, yemek platformu ve yerinde satışlar; ödeme türünün komisyonu düşülünce kalan.",
    keywords: "yemeksepeti getir trendyol platform komisyon telefon",
    source: (values) => ({
      sql: `SELECT *, total - commission AS remaining FROM (
          SELECT o.id AS id, b.business_date AS day, o.no AS number, ${labelSql("o.kind", ORDER_KINDS)} AS kind,
            CASE o.channel WHEN '' THEN 'Doğrudan' ELSE o.channel END AS channel, o.external_ref AS ref,
            ${IS_SALE} AS orders, SUM(${LINE_TOTAL}) AS total,
            COALESCE((SELECT SUM(CAST(ROUND((y.amount + y.tip) * y.commission / 10000.0) AS INTEGER))
              FROM restaurant_payment y WHERE y.order_id = o.id), 0) AS commission
          FROM ${PAID_ORDERS} JOIN ${LIVE_LINES} WHERE b.business_date BETWEEN ? AND ? GROUP BY o.id)`,
      params: [...periodDays(values)],
    }),
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      orderNo("No"),
      reportColumn.text("kind", "Servis"),
      reportColumn.text("channel", "Kanal", { width: 22 }),
      reportColumn.code("ref", "Platform no"),
      reportColumn.integer("orders", term("order"), "sum"),
      money("total", "Satış"),
      money("commission", "Komisyon"),
      money("remaining", "Kalan"),
    ],
    filters: [reportFilter.sourcePeriod()],
    groupings: [
      { key: "channel", label: "Kanala göre", columns: ["channel"] },
      { key: "kind", label: "Servise göre", columns: ["kind"] },
      BY_DAY,
    ],
    defaultGrouping: "channel",
    sort: { key: "day", direction: "desc" },
  });

/** Who was awaited, who came and who did not (R15). */
const reservations = defineReport({
  id: "reservations",
  group: "reservations",
  title: "Rezervasyon ve gelmeyenler",
  description: "Rezervasyonlar, durumu ve gelen misafirin adisyonu.",
  keywords: "gelmedi iptal no-show masa",
  source: `SELECT r.id AS id, substr(r.starts_at, 1, 10) AS day, substr(r.starts_at, 12, 5) AS hour,
      c.name AS contact, r.guests AS guests, r.status AS status,
      ${labelSql("r.status", RESERVATION_STATUSES)} AS status_name, 1 AS count,
      CASE WHEN o.id IS NULL THEN NULL ELSE ${ORDER_TOTAL} END AS total
    FROM restaurant_reservation r JOIN party_contact c ON c.id = r.contact_id
    LEFT JOIN restaurant_order o ON o.id = r.order_id AND o.deleted_at IS NULL
    WHERE r.deleted_at IS NULL`,
  rowKey: "id",
  fields: ["status"],
  columns: [
    reportColumn.day("day", "Gün"),
    reportColumn.text("hour", "Saat"),
    reportColumn.text("contact", "Müşteri", { width: 26 }),
    reportColumn.text("status_name", "Durum"),
    reportColumn.count("Rezervasyon"),
    reportColumn.integer("guests", "Kişi", "sum"),
    money("total", "Tutar"),
  ],
  filters: [
    reportFilter.period("day", { default: "month" }),
    reportFilter.choice("status", "Durum", {
      column: "status",
      options: RESERVATION_STATUSES,
    }),
  ],
  groupings: [
    { key: "status", label: "Duruma göre", columns: ["status_name"] },
    {
      key: "contact",
      label: "Müşteriye göre",
      columns: ["contact", "status_name"],
    },
    BY_DAY,
  ],
  sort: { key: "day", direction: "desc" },
});

/** How long each dish took where it is made (R16). */
const kitchen = (term: Term): ReportDefinition =>
  defineReport({
    id: "kitchen-times",
    group: "kitchen",
    title: "Hazırlama süresi",
    description: `${term("station.plural")} ve ürünler; gönderildiği andan hazır olana kadar geçen süre.`,
    keywords: "mutfak ızgara bar süre dakika gecikme",
    source: (values) => ({
      sql: `SELECT station_id || '|' || product AS id, station, dish, COUNT(*) AS count,
          CAST(ROUND(AVG(minutes)) AS INTEGER) AS average, MAX(minutes) AS longest, SUM(minutes > target) AS late
        FROM (SELECT l.station_id AS station_id, l.product_id AS product, s.name AS station, p.name AS dish,
            ${minutesSql("l.sent_at", "l.ready_at")} AS minutes, COALESCE(l.target_min, 15) AS target
          FROM restaurant_business_day b CROSS JOIN restaurant_order o ON o.business_day_id = b.id AND o.deleted_at IS NULL
          CROSS JOIN restaurant_order_line l ON l.order_id = o.id
          JOIN restaurant_station s ON s.id = l.station_id JOIN product_product p ON p.id = l.product_id
          WHERE l.sent_at IS NOT NULL AND l.ready_at IS NOT NULL AND l.qty > 0 AND l.deleted_at IS NULL
            AND b.business_date BETWEEN ? AND ?)
        GROUP BY station_id, product`,
      params: [...periodDays(values)],
    }),
    rowKey: "id",
    columns: [
      reportColumn.text("station", term("station"), { width: 24 }),
      reportColumn.text("dish", "Ürün", { width: 30 }),
      reportColumn.count("Satır"),
      { key: "average", label: "Ortalama (dk)", kind: "integer", sort: true },
      reportColumn.integer("longest", "En uzun (dk)", "max"),
      reportColumn.integer("late", "Hedefi aşan", "sum"),
    ],
    filters: [reportFilter.sourcePeriod()],
    groupings: [
      {
        key: "station",
        label: "Noktaya göre",
        columns: ["station"],
      },
    ],
    sort: { key: "longest", direction: "desc" },
  });

export { channels, deliveries, kitchen, reservations, tips, waiters };
