import type { JsonValue } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { Kurus } from "@handijitcom/decimal";
import type { SessionId, SessionSummary } from "@handijitcom/domain-treasury";
import {
  sessionPrintData,
  treasuryTemplates,
} from "@handijitcom/domain-treasury";
import type { DayTill } from "@handijitcom/domain-treasury/sqlite";
import {
  omit,
  OUTPUT,
  OUTPUT_NAMES,
  restaurantError,
} from "@handijitcom/engine-restaurant";
import type {
  DayBlocker,
  DayEndRow,
  DayFigures,
} from "@handijitcom/engine-restaurant";

import { createDeliveryList } from "./delivery-list";
import { fileOf } from "./file-name";
import { moveReferences, referencesTo } from "./merge";
import { IS_OPEN, RESTAURANT_TABLE, RESTAURANT_TABLES } from "./schema";
import { TILL_KINDS } from "./services";
import type { RestaurantWorld } from "./world";

type Compared = {
  readonly label: string;
  readonly expected: number;
};
type Reported = Compared & { readonly reported: number };
type Line = { readonly label: string; readonly amount: Kurus };

/** The day as the closing's steps show it (`CashCloseWizard`). */
type OpenDay = {
  readonly tills: readonly {
    readonly accountId: string;
    readonly summary: SessionSummary;
    readonly comparisons: readonly Compared[];
    readonly lines: readonly Line[];
    readonly sales: readonly Line[];
  }[];
  readonly blockers: readonly DayBlocker[];
  /** What waits to be given out to the staff. */
  readonly tips: number;
};
type Closing = {
  readonly sessionId: string;
  readonly counted: number;
  readonly comparisons: readonly Omit<Reported, "expected">[];
  readonly note: string | null;
  /** The questions about it the user said yes to (a large difference). */
  readonly accept: readonly string[];
};
/** What a closed day keeps: its figures, and how many times its end was taken back before. */
type Totals = DayFigures & { readonly reopened?: number };
/** One way of paying, and what a day took by it. */
type Tendered = Line & { readonly kind: string; readonly tip: number };
type DaySold = Pick<
  DayFigures,
  "comp" | "discount" | "orders" | "refunds" | "sales"
>;
type DayEnd = {
  /** What a day sold: its orders and what they came to. */
  readonly sold: (day: string) => DaySold;
  /** What stands open now: orders on no packet, and what they come to. */
  readonly openOrders: () => {
    readonly count: number;
    readonly amount: number;
  };
  /** The orders that leave the place and are not there yet. */
  readonly packets: () => number;
  readonly read: () => OpenDay;
  /** Closes the open day with the count of each till; answers the day. */
  readonly close: (closings: readonly Closing[]) => string;
  /** Takes the end of the last closed day back: the day is open again, its tills as they were. */
  readonly reopen: (day: string) => void;
  readonly list: (page: {
    /** A part of the date as it is shown: `22.12.2026`. */
    readonly search: string;
    readonly offset: number;
    readonly limit: number;
  }) => {
    readonly rows: readonly DayEndRow[];
    readonly total: number;
  };
};

/** The receipts of the cash register, typed in from its Z report. */
const Z_REPORT = "Yazarkasa Z toplamı";
const NO_DAY = "Kapatılacak gün yok; ilk satışla yeni gün açılır.";

/** The tills counted at a day's end; what a courier hands over closes empty beside them. */
const DAY_TILLS = `restaurant_business_day_till w JOIN treasury_session s ON s.id = w.session_id
  JOIN treasury_account a ON a.id = s.account_id WHERE w.business_day_id = d.id AND w.deleted_at IS NULL`;

/** The day closed last. */
const LAST_CLOSED = `SELECT id FROM restaurant_business_day WHERE status = 'closed' AND deleted_at IS NULL
  ORDER BY closed_at DESC, id DESC LIMIT 1`;

/** What is written on a day, by its table. */
const DAY_REFERENCES = referencesTo(
  RESTAURANT_TABLES,
  "restaurant_business_day"
);

const LINE_TOTAL =
  "CASE l.is_comp WHEN 1 THEN 0 ELSE l.amount - l.discount END";

/** The lines of a day's paid orders. */
const SOLD = `FROM restaurant_order o JOIN restaurant_order_line l ON l.order_id = o.id AND l.deleted_at IS NULL
  WHERE o.business_day_id = ? AND o.status = 'paid' AND o.deleted_at IS NULL`;

/** Gün sonu: what is in its way, the till's count and the day as it was then. */
const createDayEnd = (world: Omit<RestaurantWorld, "dayEnd">): DayEnd => {
  const {
    clock,
    couriers,
    data,
    days,
    outputs,
    program,
    services: { treasury },
    till,
    tips,
  } = world;
  const { db } = data;
  const store = createStore<{
    readonly id: string;
    readonly version: number;
    readonly business_date: string;
    readonly session_id: SessionId;
    readonly totals_json: string;
  }>(data, RESTAURANT_TABLE.business_day);
  const counted = createStore<{
    readonly id: string;
    readonly version: number;
    readonly business_day_id: string;
    readonly session_id: SessionId;
  }>(data, RESTAURANT_TABLE.business_day_till);
  const { list: packetList } = createDeliveryList(data, clock.now);

  const sumOf = (sql: string, day: string): number =>
    (db.prepare(sql).get(day) as { amount: number }).amount;
  /** What the day was paid with: read once, for everything that is said of it. */
  const tendered = (day: string) =>
    db
      .prepare(
        `SELECT t.name AS label, t.kind AS kind, y.amount AS amount, y.tip AS tip
          FROM (SELECT tender_id, SUM(amount) AS amount, SUM(tip) AS tip FROM restaurant_payment
            WHERE business_day_id = ? GROUP BY tender_id) y
          JOIN restaurant_tender t ON t.id = y.tender_id ORDER BY t.sort, t.id`
      )
      .all(day) as Tendered[];
  const linesOf = (
    paid: readonly Tendered[],
    amountOf: (each: Tendered) => number
  ): Line[] =>
    paid
      .map((each) => ({ label: each.label, amount: amountOf(each) as Kurus }))
      .filter(({ amount }) => amount !== 0);
  const salesOf = (day: string): number =>
    sumOf(`SELECT COALESCE(SUM(${LINE_TOTAL}), 0) AS amount ${SOLD}`, day);
  // By order first: a day left open for years is counted without keeping its orders aside.
  const sold: DayEnd["sold"] = (day) =>
    db
      .prepare(
        `SELECT COUNT(CASE WHEN refundOf IS NULL THEN 1 END) AS orders,
            COALESCE(SUM(sales), 0) AS sales,
            COALESCE(SUM(CASE WHEN refundOf IS NULL THEN discount END), 0) AS discount,
            COALESCE(SUM(CASE WHEN refundOf IS NULL THEN comp END), 0) AS comp,
            0 - COALESCE(SUM(CASE WHEN refundOf IS NOT NULL THEN sales END), 0) AS refunds
          FROM (SELECT o.refund_of_id AS refundOf, SUM(${LINE_TOTAL}) AS sales,
              SUM(CASE l.is_comp WHEN 0 THEN l.discount END) AS discount,
              SUM(CASE l.is_comp WHEN 1 THEN l.amount END) AS comp
            ${SOLD} GROUP BY o.id)`
      )
      .get(day) as DaySold;
  const figures = (day: string, paid: readonly Tendered[]): DayFigures => ({
    ...sold(day),
    voids: sumOf(
      `SELECT COALESCE(SUM(amount), 0) AS amount FROM restaurant_audit_event
        WHERE business_day_id = ? AND action IN ('void', 'cancel')`,
      day
    ),
    tips: paid.reduce((sum, { tip }) => sum + tip, 0),
    byTender: linesOf(paid, ({ amount }) => amount),
    tipsByTender: linesOf(paid, ({ tip }) => tip),
  });
  const openOrders: DayEnd["openOrders"] = () =>
    db
      .prepare(
        `SELECT COUNT(*) AS count, COALESCE(SUM((SELECT SUM(${LINE_TOTAL}) FROM restaurant_order_line l
            WHERE l.order_id = o.id AND l.deleted_at IS NULL)), 0) AS amount
          FROM restaurant_order o WHERE o.${IS_OPEN} AND o.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM restaurant_delivery d WHERE d.order_id = o.id
              AND d.status IN ('waiting', 'on_the_way') AND d.deleted_at IS NULL)`
      )
      .get() as { count: number; amount: number };
  const reopenedOf = (day: string): number =>
    (
      JSON.parse(
        (store.get(day) as { totals_json: string }).totals_json
      ) as Partial<Totals>
    ).reopened ?? 0;
  const packets = (): number =>
    (["new", "preparing", "on_the_way"] as const)
      .flatMap(
        (tab) => packetList({ tab, limit: Number.MAX_SAFE_INTEGER }).rows
      )
      .filter(({ status }) => status !== "returned").length;
  const blockers = (): readonly DayBlocker[] => {
    const { count } = openOrders();
    const waiting = packets();
    const owing = couriers
      .state()
      .couriers.filter(({ cash, delivered }) => cash !== 0 || delivered > 0)
      .map(({ name }) => name);
    return [
      ...(count === 0
        ? []
        : [
            {
              action: "orders" as const,
              text: `${String(count)} açık ${program.term("order").toLocaleLowerCase("tr")} var; ödemesini alın ya da iptal edin.`,
            },
          ]),
      ...(waiting === 0
        ? []
        : [
            {
              action: "deliveries" as const,
              text: `${String(waiting)} paket teslim edilmedi; teslim edildi ya da döndü olarak işaretleyin.`,
            },
          ]),
      ...(owing.length === 0
        ? []
        : [
            {
              action: "couriers" as const,
              text: `Kuryedeki para teslim alınmadı: ${owing.join(", ")}.`,
            },
          ]),
    ];
  };
  const openDay = (): string => {
    const { open } = days.state();
    if (open === null) throw restaurantError("WRONG_STATUS", NO_DAY);
    return open.id;
  };
  /** What the slips and the register say, the tips in it as a slip has them. */
  const compared = (
    paid: readonly Tendered[],
    sales: number
  ): readonly Compared[] => [
    ...linesOf(
      paid.filter(({ kind }) => kind === "card" || kind === "meal_card"),
      ({ amount, tip }) => amount + tip
    ).map(({ amount, label }) => ({ label, expected: amount })),
    ...(sales === 0 ? [] : [{ label: Z_REPORT, expected: sales }]),
  ];

  const templates = treasuryTemplates();
  outputs.register({
    code: OUTPUT.dayEnd,
    layouts: { "receipt-80": templates.closingRoll, A4: templates.closing },
    // By the day itself: its count is not added up again for a name.
    title: (day) => {
      const { business_date: date } = store.get(day) as {
        business_date: string;
      };
      return `${OUTPUT_NAMES[OUTPUT.dayEnd] as string} ${date.split("-").reverse().join(".")}`;
    },
    fileName: (day) =>
      fileOf(
        OUTPUT.dayEnd,
        null,
        (store.get(day) as { business_date: string }).business_date
      ),
    data: (day, company) => {
      const { session_id, totals_json } = store.get(day) as {
        session_id: SessionId;
        totals_json: string;
      };
      const said = JSON.parse(totals_json) as DayFigures;
      const line = (label: string, amount: number) =>
        amount === 0 ? [] : [{ label, amount }];
      const others = db
        .prepare(
          `SELECT a.name AS name, s.counted AS counted, s.difference AS difference
            FROM restaurant_business_day d JOIN ${DAY_TILLS} AND d.id = ? AND s.id <> ? ORDER BY a.id`
        )
        .all(day, session_id) as {
        name: string;
        counted: number;
        difference: number;
      }[];
      return sessionPrintData(treasury.sessionSummary(session_id), {
        company,
        kinds: TILL_KINDS,
        lines: [
          { label: "Satış (KDV dahil)", amount: said.sales },
          ...said.byTender.map(({ amount, label }) => ({
            label: `Satış, ${label}`,
            amount,
          })),
          ...line("İade edilen", said.refunds),
          ...line("İndirim", said.discount),
          ...line("İkram", said.comp),
          ...line("İptal", said.voids),
          // By how it was paid: only a tip in cash is in the till's own count above.
          ...said.tipsByTender.map(({ amount, label }) => ({
            label: `Bahşiş, ${label} (satışa girmez)`,
            amount,
          })),
          ...others.flatMap(({ counted, difference, name }) => [
            { label: `${name}, sayılan`, amount: counted },
            ...line(
              `${name}, ${difference < 0 ? "eksik" : "fazla"}`,
              Math.abs(difference)
            ),
          ]),
        ],
      });
    },
    // A day closed again has a paper of its own: the one before said another count.
    frozen: (day) => {
      const times = reopenedOf(day);
      return times === 0 ? true : String(times);
    },
  });

  return {
    sold,
    openOrders,
    packets,
    read: () => {
      const day = openDay();
      const [first, ...others] = till.drawers() as [DayTill, ...DayTill[]];
      const summaryOf = ({ session }: DayTill): SessionSummary =>
        treasury.sessionSummary(session.id);
      const paid = tendered(day);
      return {
        tips: tips.waiting(),
        tills: [
          {
            accountId: first.account.id,
            summary: summaryOf(first),
            comparisons: compared(paid, salesOf(day)),
            lines: [],
            sales: linesOf(paid, ({ amount }) => amount),
          },
          // The sales and the cards are the day's, asked once.
          ...others.map((each) => ({
            accountId: each.account.id,
            summary: summaryOf(each),
            comparisons: [],
            lines: [],
            sales: [],
          })),
        ],
        blockers: blockers(),
      };
    },
    close: (closings) => {
      const id = openDay();
      const [blocker] = blockers();
      if (blocker !== undefined) throw restaurantError("BLOCKED", blocker.text);
      const { date } = days.need();
      const paid = tendered(id);
      const totals = figures(id, paid);
      const expected = compared(paid, totals.sales);
      const reported = (said: Closing["comparisons"]): readonly Reported[] =>
        said.flatMap(({ label, reported: amount }) =>
          expected
            .filter((each) => each.label === label)
            .map((each) => ({ ...each, reported: amount }))
        );
      const drawers = till.drawers().map(({ session }) => session.id);
      const counts = drawers.map((session) =>
        closings.find(({ sessionId }) => sessionId === session)
      );
      if (counts.includes(undefined) || closings.length !== drawers.length)
        throw restaurantError("INVALID", "Her kasayı ayrı sayıp yazın.");
      // The couriers have handed all over: their accounts close empty, with the till.
      const ofCouriers = treasury
        .listAccounts({ kind: "cash" })
        .filter(({ ownerType }) => ownerType !== null)
        .flatMap((account) => treasury.currentSession(account.id) ?? []);
      treasury.closeSessions([
        ...(counts as readonly Closing[]).map(
          ({ accept, comparisons, counted, note, sessionId }) => ({
            accept,
            sessionId: sessionId as SessionId,
            date,
            counted: counted as Kurus,
            comparisons: reported(comparisons) as never,
            note,
          })
        ),
        ...ofCouriers.map((session) => ({
          sessionId: session.id,
          date,
          counted: 0 as Kurus,
        })),
      ]);
      for (const session_id of drawers)
        counted.insert({ business_day_id: id, session_id });
      const { version } = store.get(id) as { version: number };
      const reopened = reopenedOf(id);
      store.update(id, version, {
        status: "closed",
        closed_at: clock.now(),
        session_id: drawers[0],
        totals_json: {
          ...totals,
          ...(reopened === 0 ? {} : { reopened }),
        } as unknown as JsonValue,
      } as never);
      outputs.render({ output: OUTPUT.dayEnd, record: id });
      return id;
    },
    reopen: (id) => {
      const last = db.prepare(LAST_CLOSED).get() as { id: string } | undefined;
      if (last?.id !== id)
        throw restaurantError(
          "WRONG_STATUS",
          "Yalnız son yapılan gün sonu geri alınabilir."
        );
      const { open } = days.state();
      if (open !== null) {
        // An order has its number of its day, on the bill in the customer's hand too.
        const { count } = db
          .prepare(
            "SELECT COUNT(*) AS count FROM restaurant_order WHERE business_day_id = ?"
          )
          .get(open.id) as { count: number };
        if (count > 0)
          throw restaurantError(
            "WRONG_STATUS",
            "Bu gün sonundan sonra yeni satış yapıldı; gün sonu artık geri alınamaz. Sayım yanlışsa farkı Kasa hareketleri’nde “Kasaya para koyma” ya da “Kasadan para alma” olarak yazın."
          );
      }
      const { version } = store.get(id) as { version: number };
      const totals = { reopened: reopenedOf(id) + 1 };
      const next = open === null ? undefined : store.get(open.id);
      // One day is open at a time: what was written since goes on with the day opened again.
      if (next !== undefined) store.remove(next.id, next.version);
      store.update(id, version, {
        status: "open",
        closed_at: null,
        session_id: null,
        totals_json: totals as unknown as JsonValue,
      } as never);
      if (next !== undefined) moveReferences(data, DAY_REFERENCES, next.id, id);
      for (const row of counted.list({
        where: "business_day_id = ?",
        params: [id],
      })) {
        counted.remove(row.id, row.version);
        treasury.reopenSession(row.session_id);
      }
    },
    list: ({ limit, offset, search }) => {
      const from = `FROM restaurant_business_day d WHERE d.status = 'closed' AND d.deleted_at IS NULL
          AND strftime('%d.%m.%Y', d.business_date) LIKE '%' || ? || '%'`;
      return {
        total: (
          db.prepare(`SELECT COUNT(*) AS total ${from}`).get(search) as {
            total: number;
          }
        ).total,
        rows: (
          db
            .prepare(
              `SELECT d.id AS id, d.id = (${LAST_CLOSED}) AS canReopen, d.business_date AS date, d.closed_at AS closedAt, d.totals_json AS totals,
                  (SELECT SUM(s.expected) FROM ${DAY_TILLS}) AS expected,
                  (SELECT SUM(s.counted) FROM ${DAY_TILLS}) AS counted,
                  (SELECT json_group_array(json_object('name', name, 'difference', difference)) FROM
                    (SELECT a.name AS name, s.difference AS difference FROM ${DAY_TILLS} ORDER BY a.id)) AS tills,
                  COALESCE((SELECT group_concat(s.note, ' · ') FROM ${DAY_TILLS} AND s.note <> ''), '') AS note
                ${from} ORDER BY d.business_date DESC, d.closed_at DESC LIMIT ? OFFSET ?`
            )
            .all(search, limit, offset) as (Omit<
            DayEndRow,
            "canReopen" | "orders" | "sales" | "tills"
          > & {
            canReopen: number;
            totals: string;
            tills: string;
          })[]
        ).map((row) => {
          const { orders, sales } = JSON.parse(row.totals) as DayFigures;
          return {
            ...omit(row, "totals"),
            canReopen: row.canReopen === 1,
            tills: JSON.parse(row.tills) as DayEndRow["tills"],
            orders,
            sales,
          };
        }),
      };
    },
  };
};

export type { DayEnd };
export { createDayEnd, Z_REPORT };
