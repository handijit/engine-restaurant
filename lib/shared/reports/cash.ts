import {
  cashDayReport,
  countedMovementSql,
  takesBackSql,
} from "@handijitcom/domain-treasury";
import { defineReport, reportColumn, reportFilter } from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";

import { TILL_KINDS } from "../billing";
import { BY_DAY, money } from "./common";
import type { Term } from "./common";

/** The till's movements of the days (R10). */
const cashDay = (term: Term): ReportDefinition =>
  cashDayReport({
    id: "cash-day",
    group: "treasury",
    partyLabel: term("contact"),
    kinds: TILL_KINDS.map(({ id, label }) => ({ id, label })),
  });

/** What each closing expected, counted and missed (R10). */
const dayEnds = defineReport({
  id: "day-ends",
  group: "treasury",
  title: "Gün sonları",
  description: "Kapanan günlerin satışı, sayılan kasası ve farkı.",
  keywords: "kasa farkı eksik fazla sayım z",
  source: `SELECT d.id AS id, d.business_date AS day, d.totals_json ->> '$.orders' AS orders,
      d.totals_json ->> '$.sales' AS sales, SUM(s.expected) AS expected, SUM(s.counted) AS counted,
      SUM(MAX(-s.difference, 0)) AS short, SUM(MAX(s.difference, 0)) AS over,
      COALESCE(group_concat(NULLIF(s.note, ''), ' · '), '') AS note
    FROM restaurant_business_day d JOIN treasury_session s ON s.closing_date = d.business_date
    JOIN treasury_account a ON a.id = s.account_id AND a.kind = 'cash' AND a.owner_type IS NULL
    WHERE d.status = 'closed' AND d.deleted_at IS NULL GROUP BY d.id`,
  rowKey: "id",
  columns: [
    reportColumn.day("day", "Gün"),
    reportColumn.integer("orders", "Sipariş", "sum"),
    money("sales", "Satış"),
    money("expected", "Kasada olması gereken", { total: undefined }),
    money("counted", "Sayılan", { total: undefined }),
    money("short", "Eksik"),
    money("over", "Fazla"),
    reportColumn.text("note", "Farkın nedeni", { width: 30 }),
  ],
  filters: [reportFilter.period("day", { default: "month" })],
  sort: { key: "day", direction: "desc" },
});

/**
 * What each payout took out of a card's account, added up once: a payout is of thousands of payments.
 * It says which payments are paid out as things stand, so a payout taken back is none.
 */
const PAYOUTS = `SELECT group_id, account_id, MAX(date) AS paid_on, SUM(amount) AS taken,
    SUM(CASE kind WHEN 'commission' THEN amount ELSE 0.0 END) AS commission
  FROM treasury_movement WHERE group_id IS NOT NULL AND kind IN ('pos_settlement', 'commission')
    AND reversed_by IS NULL AND reversal_of IS NULL GROUP BY group_id, account_id`;

/**
 * A payment nothing was ever done to, which nearly every one is: it counts, and is told so without
 * looking for what took it back.
 */
const UNTOUCHED = `m.amount > 0 AND m.reversed_by IS NULL AND m.reversal_of IS NULL AND m.document_ref_id IS NULL
          AND m.id NOT IN (SELECT document_ref_id FROM treasury_movement
            WHERE document_ref_type = 'treasury.movement' AND document_ref_id IS NOT NULL)`;

/** What the cards' companies took, and what they still owe (R11). */
const claims = defineReport({
  id: "card-claims",
  group: "treasury",
  title: "Kart alacakları ve komisyon",
  description:
    "Kartla ve yemek kartıyla alınan ödemeler; yatanın kesilen, bekleyenin beklenen komisyonu.",
  keywords: "banka pos yemek kartı multinet sodexo ticket komisyon",
  // A payout's commission is shared out over the payments it came for: what left the card's account
  // in it, the net and the commission, is what they were together. A payment taken back on a later
  // day is seen on both: it was the company's debt on its own day, and is taken off on that one.
  source: `SELECT id, day, tender, status, status_name, amount, commission, amount - commission AS net, paid_on
    FROM (SELECT m.id AS id, m.date AS day, a.name AS tender, m.amount AS amount,
        CASE WHEN m.settlement_id IS NULL THEN 'waiting' ELSE 'paid' END AS status,
        CASE WHEN m.settlement_id IS NULL THEN 'Bekliyor' ELSE 'Yattı' END AS status_name,
        x.paid_on AS paid_on,
        CAST(ROUND(COALESCE(m.amount * x.commission / x.taken, CASE WHEN m.settlement_id IS NULL
          THEN m.amount * COALESCE(a.commission_ppm, 0) / 1000000.0 ELSE 0 END)) AS INTEGER) AS commission
      FROM treasury_account a CROSS JOIN treasury_movement m ON m.account_id = a.id
      LEFT JOIN (${PAYOUTS}) x ON x.group_id = m.settlement_id AND x.account_id = m.account_id
      WHERE a.kind = 'pos' AND a.owner_type = 'restaurant.tender' AND m.method = 'card'
        AND ((${UNTOUCHED}) OR ((m.amount > 0 OR EXISTS (SELECT 1 FROM treasury_movement paid
          WHERE paid.id = ${takesBackSql("m")} AND paid.amount > 0))
        AND ${countedMovementSql("m")})))`,
  rowKey: "id",
  fields: ["status"],
  columns: [
    reportColumn.day("day", "Gün"),
    reportColumn.text("tender", "Ödeme türü", { width: 24 }),
    reportColumn.text("status_name", "Durum"),
    reportColumn.day("paid_on", "Yattığı gün"),
    money("amount", "Ödeme"),
    money("commission", "Komisyon"),
    money("net", "Kalan"),
  ],
  filters: [
    reportFilter.period("day", { default: "month" }),
    reportFilter.choice("status", "Durum", {
      column: "status",
      options: [
        { value: "waiting", label: "Bekliyor" },
        { value: "paid", label: "Yattı" },
      ],
    }),
  ],
  groupings: [
    {
      key: "tender",
      label: "Ödeme türüne göre",
      columns: ["tender", "status_name"],
    },
    BY_DAY,
  ],
  sort: { key: "day", direction: "desc" },
});

export { cashDay, claims, dayEnds };
