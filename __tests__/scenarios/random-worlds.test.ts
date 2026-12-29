import type {
  OrderView,
  SaleCard,
  TenderChoice,
  TodayView,
} from "@handijitcom/engine-restaurant";
import type { RestaurantWorld } from "@handijitcom/engine-restaurant/sqlite";
import { createTestWorld } from "@handijitcom/engine-restaurant/testing";
import type { TestWorld } from "@handijitcom/engine-restaurant/testing";
import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import { describe, expect, it } from "vitest";

import { claims } from "../../lib/shared/reports/cash";
import { campaigns, payments } from "../../lib/shared/reports/sales";

const ONE = 10_000;
const DAY_MS = 86_400_000;
const START = Date.parse("2026-11-02T09:00:00Z");
/** What one of the dishes takes of its material. */
const PORTION = 2_000;

type Row = Readonly<Record<string, unknown>> & { readonly id: string };
type World = {
  readonly host: TestWorld;
  readonly engine: RestaurantWorld;
  readonly clock: { now: number };
  readonly products: readonly string[];
  readonly option: string;
  readonly tables: readonly string[];
  readonly people: readonly string[];
  readonly addresses: ReadonlyMap<string, string>;
  readonly staff: readonly string[];
  readonly courier: string;
  readonly tenders: Readonly<Record<string, string>>;
  readonly reasons: Readonly<Record<string, string>>;
  readonly material: string;
  readonly rule: string | null;
  /** What must not change any more, as it was first seen. */
  readonly seen: Map<string, string>;
  /** What no till should answer. */
  readonly refused: string[];
};

const pick = <T>(rows: readonly T[], draw = 0): T | undefined =>
  rows[Math.floor(draw * rows.length)];
const all = <R = Row>(
  { engine }: World,
  sql: string,
  ...params: readonly (number | string)[]
): R[] => engine.data.db.prepare(sql).all(...params) as R[];

const setup = (kind: "cafe" | "restaurant") => (): World => {
  const clock = { now: START };
  let engine: RestaurantWorld | undefined;
  const host = createTestWorld({
    now: () => clock.now,
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  host.call("core.preset.apply", { kind });
  const save = (record: string, values: object): string =>
    host.call<{ id: string }>(`${record}:save`, values).id;
  const rows = (record: string, input: object = {}): readonly Row[] =>
    host.call<{ rows: readonly Row[] }>(`${record}:list`, {
      limit: 100,
      ...input,
    }).rows;
  const group = save("catalog.group", { name: "Yemekler" });
  const material = save("inventory.material", { name: "Kıyma", unit: "kg" });
  const extras = save("catalog.option-group", {
    name: "Ek",
    min_select: 0,
    max_select: 1,
    options: [{ name: "Kaşar", effect: "add", price_delta: 1_733 }],
  });
  const products = [33_333, 19_999, 4_001].map((price, index) =>
    save("catalog.product", {
      name: `Ürün ${String(index)}`,
      price,
      group,
      ...(index === 2
        ? {}
        : {
            station: rows("kitchen.station")[0]?.id,
            option_groups: [extras],
          }),
    })
  );
  for (const product of products.slice(0, 2))
    save("recipes.recipe", { product, lines: [{ material, qty: PORTION }] });
  save("pricing.promotion", {
    name: "3 al 2 öde",
    kind: "buy_pay",
    buy: 3,
    pay: 2,
    products: [products[2]],
  });
  const people = ["Ayşe", "Veli", "Can"].map((name, index) =>
    save("party.contact", {
      name,
      kind: "customer",
      phone: `0532 111 22 3${String(index)}`,
      opening_balance: index * 10_000,
    })
  );
  const hall = save("floor.hall", { name: "Salon" });
  host.call("inventory.receive", {
    lines: [{ material, qty: 100 * ONE, unitPrice: 0, vatRate: 100 }],
  });
  return {
    host,
    engine: engine as RestaurantWorld,
    clock,
    products,
    option: host.call<SaleCard>("catalog.card", { product: products[0] })
      .optionGroups[0]?.options[0]?.id as string,
    tables: [1, 2, 3, 4].map((no) =>
      save("floor.table", { name: `Masa ${String(no)}`, hall })
    ),
    people,
    addresses: new Map(
      people.map((contact) => [
        contact,
        save("party.address", {
          contact,
          label: "Ev",
          neighborhood: "Moda",
          address: "Çiçek Sok. 5",
          district: "Kadıköy",
          city: "İstanbul",
        }),
      ])
    ),
    staff: ["Ali", "Ece"].map((name) =>
      save("staff.employee", { name, duty: "waiter" })
    ),
    courier: save("staff.employee", { name: "Efe", duty: "courier" }),
    tenders: Object.fromEntries(
      host
        .call<readonly TenderChoice[]>("treasury.tenders")
        .map((tender) => [tender.kind, tender.id])
    ),
    reasons: Object.fromEntries(
      rows("core.reason").map((row) => [row["kind"], row.id])
    ),
    material,
    rule:
      kind === "cafe"
        ? save("loyalty.rule", {
            name: "Kart",
            groups: [group],
            stamps: 2,
            reward: products[2],
          })
        : null,
    seen: new Map(),
    refused: [],
  };
};

/** What succeeded at least once: a world that only refuses proves nothing. */
const done = new Set<string>();
/** Asks for an operation; a refusal is an answer, a fault breaks the world. */
const ask = ({ host }: World, channel: string, input: unknown): string => {
  const { ok, code } = host.answer<{ ok: boolean; code?: string }>(
    channel,
    input
  );
  if (ok) done.add(channel);
  return ok ? "ok" : String(code);
};
const orderOf = ({ host }: World, order: string): OrderView =>
  host.call("orders.get", { order });
const someOrder = (
  world: World,
  draw: number | undefined,
  where = "status IN ('open', 'bill_requested')"
): OrderView | undefined => {
  const row = pick(
    all(
      world,
      `SELECT id FROM restaurant_order WHERE deleted_at IS NULL AND ${where} ORDER BY id`
    ),
    draw
  );
  return row && orderOf(world, row.id);
};
/** A line of an open order, sent or not. */
const someLine = (world: World, order?: number, line?: number) => {
  const found = someOrder(world, order);
  return found && pick(found.lines, line);
};
const reasonOf = ({ reasons }: World, kind: string) => ({
  reasonId: reasons[kind],
});
const moneyOf = (
  { tenders }: World,
  order: OrderView,
  [share = 0, how = 0, tip = 0]: readonly number[]
): object[] => {
  const amount =
    share > 0.4 ? order.due : Math.max(1, Math.floor(order.due * share));
  return amount === 0
    ? []
    : [
        {
          tender:
            tenders[
              pick(["cash", "card", "credit", "meal_card"], how) as string
            ],
          amount,
          tip: tip > 0.7 && how < 0.5 ? 777 : 0,
        },
      ];
};

type Step = (world: World, draws: readonly number[]) => unknown;
const STEPS: Readonly<Record<string, Step>> = {
  /** A dish on a table's order, on the counter's, or for the door. */
  add: (
    world,
    [where = 0, which = 0, what = 0, many = 0, who = 0, extra = 0]
  ) => {
    const open = someOrder(world, which);
    const product = pick(world.products, what);
    const contactId = who < 0.7 ? pick(world.people, who / 0.7) : null;
    return ask(world, "orders.line.add", {
      order: where < 0.4 ? (open?.id ?? null) : null,
      open:
        where < 0.75
          ? { kind: "table", tableId: pick(world.tables, which), contactId }
          : where < 0.9 || contactId === null
            ? { kind: "counter", contactId }
            : {
                kind: "delivery",
                contactId,
                delivery: { address: world.addresses.get(contactId ?? "") },
              },
      line: {
        product,
        qty: ONE * (1 + Math.floor(many * 3)),
        options:
          extra > 0.6 && product !== world.products[2] ? [world.option] : [],
      },
    });
  },
  send: (world, [which]) =>
    ask(world, "orders.send", { order: someOrder(world, which)?.id ?? "x" }),
  change: (world, [order, line, up = 0]) =>
    ask(world, "orders.line.change", {
      line: someLine(world, order, line)?.id ?? "x",
      delta: up > 0.4 ? ONE : -ONE,
    }),
  drop: (world, [order, line]) =>
    ask(world, "orders.line.drop", {
      line: someLine(world, order, line)?.id ?? "x",
    }),
  void: (world, [order, line, many = 0]) => {
    const found = someLine(world, order, line);
    return ask(world, "orders.line.void", {
      line: found?.id ?? "x",
      qty: many > 0.5 ? found?.qty : ONE,
      ...reasonOf(world, "void"),
    });
  },
  comp: (world, [order, line, back = 0]) =>
    ask(world, "orders.line.comp", {
      line: someLine(world, order, line)?.id ?? "x",
      reason: back > 0.8 ? null : reasonOf(world, "comp"),
    }),
  price: (world, [order, line, price = 0]) =>
    ask(world, "orders.line.price", {
      line: someLine(world, order, line)?.id ?? "x",
      unitPrice: Math.floor(price * 30_000),
      ...reasonOf(world, "price_override"),
    }),
  discount: (world, [order, percent = 0]) =>
    ask(world, "orders.discount", {
      order: someOrder(world, order)?.id ?? "x",
      lines: null,
      percent: Math.floor(percent * 5_000),
      reason: reasonOf(world, "discount"),
    }),
  off: (world, [order, how = 0, much = 0]) =>
    ask(world, "orders.off", {
      order: someOrder(world, order)?.id ?? "x",
      off:
        how < 0.2
          ? null
          : how < 0.6
            ? { rate: 1 + Math.floor(much * 9_999) }
            : { amount: 1 + Math.floor(much * 20_000) },
    }),
  moveTable: (world, [order, table]) =>
    ask(world, "orders.move-table", {
      order: someOrder(world, order)?.id ?? "x",
      table: pick(world.tables, table),
    }),
  moveLines: (world, [order, line, table]) => {
    const found = someOrder(world, order);
    return ask(world, "orders.move-lines", {
      order: found?.id ?? "x",
      lines: [{ line: pick(found?.lines ?? [], line)?.id ?? "x", qty: ONE }],
      toTable: pick(world.tables, table),
    });
  },
  merge: (world, [from, into]) =>
    ask(world, "orders.merge", {
      from: someOrder(world, from)?.id ?? "x",
      into: someOrder(world, into)?.id ?? "x",
    }),
  cancel: (world, [order, made = 0]) =>
    ask(world, "orders.cancel", {
      order: someOrder(world, order)?.id ?? "x",
      isPrepared: made > 0.5,
      ...reasonOf(world, "cancel"),
    }),
  bill: (world, [order]) =>
    ask(world, "billing.bill", { order: someOrder(world, order)?.id ?? "x" }),
  pay: (world, [which, ...draws]) => {
    const order = someOrder(world, which);
    if (order === undefined) return "none";
    if (order.hasDrafts) ask(world, "orders.send", { order: order.id });
    return ask(world, "billing.pay", {
      order: order.id,
      payments: moneyOf(world, order, draws),
      reason: "Tanıdık",
    });
  },
  reverse: (world, [which]) =>
    ask(world, "billing.payment.reverse", {
      payment:
        pick(all(world, "SELECT id FROM restaurant_payment ORDER BY id"), which)
          ?.id ?? "x",
      reason: "Yanlış",
    }),
  correct: (world, [which, how]) =>
    ask(world, "billing.payment.correct", {
      payment:
        pick(all(world, "SELECT id FROM restaurant_payment ORDER BY id"), which)
          ?.id ?? "x",
      tender: world.tenders[pick(["cash", "card"], how) as string],
      reason: "Yanlış",
    }),
  refund: (world, [which, line, how, many = 0]) => {
    const order = someOrder(
      world,
      which,
      "status = 'paid' AND refund_of_id IS NULL"
    );
    const sold = pick(order?.lines ?? [], line);
    return ask(world, "billing.refund", {
      order: order?.id ?? "x",
      lines: [
        { line: sold?.id ?? "x", qty: many > 0.5 ? (sold?.qty ?? 1) : ONE },
      ],
      tender: world.tenders[pick(["cash", "card", "credit"], how) as string],
      reason: reasonOf(world, "refund"),
    });
  },
  collect: (world, [who, amount = 0, how]) =>
    ask(world, "billing.collect", {
      contact: pick(world.people, who),
      amount: 1 + Math.floor(amount * 30_000),
      tender: world.tenders[pick(["cash", "card"], how) as string],
    }),
  tips: (world, [amount = 0, how = 0]) => {
    const { tips } = world.host.call<{ tips: number }>("treasury.state");
    return ask(world, "staff.tips.distribute", {
      rule: how > 0.5 ? "hours" : "equal",
      amount: Math.max(1, Math.ceil(tips * amount)),
      people: world.staff.map((staff, index) => ({
        staff,
        minutes: 200 + index * 97,
      })),
    });
  },
  tipsBack: (world, [which]) =>
    ask(world, "staff.tips.takeBack", {
      share:
        pick(
          all(
            world,
            "SELECT id FROM restaurant_tip_share WHERE reverses_id IS NULL ORDER BY id"
          ),
          which
        )?.id ?? "x",
      reason: "Yanlış",
    }),
  out: (world, [which]) => {
    const order = someOrder(
      world,
      which,
      "kind = 'delivery' AND status IN ('open', 'bill_requested')"
    );
    if (order?.hasDrafts === true)
      ask(world, "orders.send", { order: order.id });
    return ask(world, "delivery.out", {
      orders: [order?.id ?? "x"],
      courier: world.courier,
    });
  },
  arrive: (world, [which, back = 0, ...draws]) => {
    const row = pick(
      all(
        world,
        "SELECT order_id AS id FROM restaurant_delivery WHERE deleted_at IS NULL AND status = 'on_the_way' ORDER BY id"
      ),
      which
    );
    if (row === undefined) return "none";
    return back > 0.75
      ? ask(world, "delivery.returned", { order: row.id })
      : ask(world, "delivery.delivered", {
          order: row.id,
          payments: moneyOf(world, orderOf(world, row.id), [1, ...draws]),
        });
  },
  float: (world, [amount = 0]) =>
    ask(world, "delivery.float", {
      courier: world.courier,
      amount: 1 + Math.floor(amount * 5_000),
    }),
  settle: (world, [gap = 0]) => {
    const [courier] = world.host.call<{
      couriers: readonly { cash: number }[];
    }>("delivery.couriers").couriers;
    return ask(world, "delivery.settle", {
      courier: world.courier,
      counted: Math.max(0, (courier?.cash ?? 0) + (gap > 0.7 ? -1_000 : 0)),
    });
  },
  redeem: (world, [which]) =>
    ask(world, "loyalty.redeem", {
      order:
        someOrder(world, which, "status = 'open' AND contact_id IS NOT NULL")
          ?.id ?? "x",
      rule: world.rule ?? "x",
      line: { product: world.products[2] },
    }),
  count: (world, [many = 0]) => {
    const { host, material } = world;
    const started = host.answer<{ value?: { id: string } }>(
      "inventory.count.start",
      undefined
    );
    if (started.value === undefined) return "none";
    const count = started.value.id;
    ask(world, "inventory.count.set", {
      count,
      material,
      counted: Math.floor(many * 100) * ONE,
    });
    return ask(world, "inventory.count.post", { count });
  },
  undo: (world) => {
    const last = world.host.call<{ step: number } | null>("core.undo.peek");
    return last === null
      ? "none"
      : ask(world, "core.undo", { step: last.step });
  },
  close: (world) => {
    const read = world.host.answer<{
      value?: {
        tills: readonly [
          { summary: { expected: number; session: { id: string } } },
        ];
      };
    }>("treasury.session.read", undefined);
    // Nothing was sold since the last day end.
    if (read.value === undefined) return "no day";
    const { expected, session } = read.value.tills[0].summary;
    const answer = ask(world, "treasury.session.close", {
      counts: [{ sessionId: session.id, counted: expected }],
    });
    // Open orders, packets on their way and couriers with money keep the day open.
    if (answer === "ok") world.clock.now += DAY_MS;
    else if (answer !== "BLOCKED") world.refused.push(answer);
    return answer;
  },
  /** Everything that keeps the day open is finished, then the day too. */
  finish: (world) => {
    for (const { id } of all(
      world,
      "SELECT order_id AS id FROM restaurant_delivery WHERE deleted_at IS NULL AND status = 'on_the_way'"
    ))
      ask(world, "delivery.returned", { order: id });
    for (const { id } of all(
      world,
      "SELECT id FROM restaurant_order WHERE deleted_at IS NULL AND status IN ('open', 'bill_requested')"
    ))
      if (
        ask(world, "orders.cancel", {
          order: id,
          isPrepared: false,
          ...reasonOf(world, "cancel"),
        }) !== "ok"
      )
        STEPS["pay"]?.(world, [0, 1, 0, 0]);
    STEPS["settle"]?.(world, [0]);
    return STEPS["close"]?.(world, []);
  },
};

/** Whether something written once is still as it was. */
const same = ({ seen }: World, key: string, now: string): boolean => {
  const first = seen.get(key) ?? now;
  seen.set(key, first);
  return first === now;
};
const TOTAL = "CASE l.is_comp WHEN 1 THEN 0 ELSE l.amount - l.discount END";
const none = (name: string, sql: string): Invariant<World> => ({
  name,
  check: (world) => all(world, sql).map((row) => JSON.stringify(row)),
});

/** What a report over the whole file must say, in the plainest words, whatever indexes it reads by. */
const PLAIN: readonly (readonly [{ readonly source: unknown }, string])[] = [
  [
    payments,
    `SELECT p.id, d.business_date, t.name, o.no, p.amount, p.tip, p.amount + p.tip
     FROM restaurant_payment p, restaurant_business_day d, restaurant_tender t, restaurant_order o
     WHERE d.id = p.business_day_id AND t.id = p.tender_id AND o.id = p.order_id`,
  ],
  [
    campaigns((key) => key),
    `SELECT l.id, d.business_date, l.campaign, l.name, o.no, l.qty, l.amount, l.campaign_amount, ${TOTAL}
     FROM restaurant_order_line l, restaurant_order o, restaurant_business_day d
     WHERE o.id = l.order_id AND d.id = o.business_day_id AND o.status = 'paid'
       AND o.deleted_at IS NULL AND l.deleted_at IS NULL AND l.campaign_amount <> 0`,
  ],
];
/** The card payments that count: neither of a pair one day and one account wrote and took back. */
const CARD_MONEY = `SELECT m.id, m.date, m.amount FROM treasury_movement m, treasury_account a
  WHERE a.id = m.account_id AND a.kind = 'pos' AND a.owner_type = 'restaurant.tender' AND m.method = 'card'
    AND (m.amount > 0 OR EXISTS (SELECT 1 FROM treasury_movement f WHERE f.amount > 0
      AND (f.id = m.reversal_of OR (f.id = m.document_ref_id AND m.kind IN ('refund', 'adjustment')))))
    AND NOT EXISTS (SELECT 1 FROM treasury_movement f WHERE f.account_id = m.account_id AND f.date = m.date
      AND f.amount = -m.amount AND (f.id IN (m.reversed_by, m.reversal_of)
        OR (f.id = m.document_ref_id AND m.kind IN ('refund', 'adjustment'))
        OR (f.document_ref_id = m.id AND f.kind IN ('refund', 'adjustment'))))`;

const INVARIANTS: readonly Invariant<World>[] = [
  // 2: what was paid is what the order comes to; a tip is in neither.
  none(
    "a paid order's payments are its total",
    `SELECT o.id, o.no,
       (SELECT COALESCE(SUM(${TOTAL}), 0) FROM restaurant_order_line l WHERE l.order_id = o.id AND l.deleted_at IS NULL) AS total,
       (SELECT COALESCE(SUM(p.amount), 0) FROM restaurant_payment p WHERE p.order_id = o.id) AS paid
     FROM restaurant_order o WHERE o.deleted_at IS NULL AND o.status = 'paid' AND total <> paid`
  ),
  {
    // 1, 2: the screen's numbers are the lines' and the payments'.
    name: "an open order says what is left of it",
    check: (world) =>
      all(
        world,
        "SELECT id FROM restaurant_order WHERE deleted_at IS NULL AND status IN ('open', 'bill_requested')"
      ).flatMap(({ id }) => {
        const { due, lines, paid, total } = orderOf(world, id);
        const sum = lines.reduce((whole, line) => whole + line.total, 0);
        return sum === total && due === total - paid && due >= 0 && total >= 0
          ? []
          : [`${id}: ${JSON.stringify({ sum, total, paid, due })}`];
      }),
  },
  none(
    "no line is taken back more than there was of it",
    `SELECT l.id FROM restaurant_order_line l JOIN restaurant_order_line v ON v.void_of_id = l.id
     WHERE l.deleted_at IS NULL GROUP BY l.id HAVING SUM(v.qty) + l.qty < 0`
  ),
  none(
    "a refund is no more than what was sold",
    `SELECT s.id FROM restaurant_order s JOIN restaurant_order b ON b.refund_of_id = s.id
     GROUP BY s.id HAVING -(SELECT SUM(${TOTAL}) FROM restaurant_order_line l JOIN restaurant_order x ON x.id = l.order_id
       WHERE x.refund_of_id = s.id AND l.deleted_at IS NULL)
       > (SELECT SUM(${TOTAL}) FROM restaurant_order_line l WHERE l.order_id = s.id AND l.deleted_at IS NULL)`
  ),
  // 4: what was sent took its materials once, however it was divided since.
  {
    name: "a sent dish takes its materials once",
    check: (world) =>
      all<{ id: string; qty: number; taken: number }>(
        world,
        `SELECT l.id, l.qty, COALESCE((SELECT SUM(c.qty) FROM restaurant_consumption c
           WHERE c.order_line_id = l.id AND c.kind IN ('sale', 'split')), 0) AS taken
         FROM restaurant_order_line l JOIN restaurant_order o ON o.id = l.order_id AND o.refund_of_id IS NULL
         WHERE l.deleted_at IS NULL AND l.void_of_id IS NULL AND l.sent_at IS NOT NULL
           AND l.product_id IN (?, ?)`,
        world.products[0] as string,
        world.products[1] as string
      )
        .filter(({ qty, taken }) => taken !== (qty * PORTION) / ONE)
        .map((row) => JSON.stringify(row)),
  },
  // 6: every balance is its movements.
  none(
    "the stock is its movements",
    `SELECT m.variant_id AS id FROM stock_movement m GROUP BY m.variant_id
     HAVING SUM(m.direction * m.quantity) <>
       COALESCE((SELECT SUM(b.quantity) FROM stock_balance b WHERE b.variant_id = m.variant_id), 0)`
  ),
  none(
    "an account holds the sum of its movements, the till never less than nothing",
    `SELECT b.account_id AS id, b.balance FROM treasury_balance b JOIN treasury_account a ON a.id = b.account_id
     WHERE b.balance <> COALESCE((SELECT SUM(m.amount) FROM treasury_movement m WHERE m.account_id = b.account_id), 0)
       OR (a.kind = 'cash' AND b.balance < 0)`
  ),
  {
    name: "a customer owes what the statement says",
    check: (world) =>
      world.people.flatMap((contact) => {
        const { balance } = world.host.call<{ balance: number }>(
          "party.account.state",
          { contact }
        );
        const { closing } = world.host.call<{ closing: number }>(
          "party.account.statement",
          { contact }
        );
        return closing === balance
          ? []
          : [`${contact}: ${String(closing)} and ${String(balance)}`];
      }),
  },
  // 10: an order's debt is its payments on account, written once.
  none(
    "an order's debt is what was left on account",
    `SELECT COALESCE(o.refund_of_id, o.id) AS id, SUM(p.amount) AS left_on,
       COALESCE((SELECT SUM(CASE m.side WHEN 'debit' THEN m.amount ELSE -m.amount END) FROM party_movement m
         WHERE m.source_type = 'restaurant.order' AND m.source_id = COALESCE(o.refund_of_id, o.id)), 0) AS owed
     FROM restaurant_payment p JOIN restaurant_order o ON o.id = p.order_id
     WHERE p.account_id IS NOT NULL GROUP BY 1 HAVING left_on <> owed`
  ),
  // 11: nobody is given a tip no guest left.
  none(
    "no more tips are given out than were left",
    `SELECT (SELECT COALESCE(SUM(tip), 0) FROM restaurant_payment) AS id,
       (SELECT COALESCE(SUM(amount), 0) FROM restaurant_tip_share) AS given WHERE given > id`
  ),
  none(
    "a stamp card never goes below nothing",
    "SELECT contact_id AS id, SUM(delta) AS left FROM restaurant_stamp GROUP BY contact_id, rule_id HAVING left < 0"
  ),
  // 7: nothing is given up without a reason, but a discount, whose reason may be left out.
  none(
    "what is given up has its reason",
    `SELECT id, action FROM restaurant_audit_event
     WHERE action IN ('void', 'comp', 'refund', 'cancel', 'price_override') AND reason = '' AND note = ''`
  ),
  {
    // 5, 13, 14: a closed day, and a paper once printed, stay as they were.
    name: "what is closed or printed does not change",
    check: (world) =>
      [
        ...all<{ id: string; now: string }>(
          world,
          `SELECT d.id, d.totals_json || (SELECT COUNT(*) || ' ' || COALESCE(SUM(p.amount), 0) || ' ' || COALESCE(SUM(p.tip), 0)
             FROM restaurant_payment p WHERE p.business_day_id = d.id)
           || (SELECT ' ' || COUNT(*) || ' ' || COALESCE(SUM(${TOTAL}), 0) FROM restaurant_order_line l
             JOIN restaurant_order o ON o.id = l.order_id WHERE o.business_day_id = d.id AND l.deleted_at IS NULL) AS now
         FROM restaurant_business_day d WHERE d.status = 'closed'`
        ),
        ...all<{ id: string; now: string }>(
          world,
          "SELECT id, data_json AS now FROM restaurant_bill"
        ),
      ].flatMap(({ id, now }) =>
        same(world, id, now) ? [] : [`${id}: ${now}`]
      ),
  },
  {
    name: "a report and the list of orders say what the tables hold, row by row",
    check: (world) => {
      const differing = (one: string, other: string): readonly string[] =>
        [`${one} EXCEPT ${other}`, `${other} EXCEPT ${one}`].flatMap((sql) =>
          all(world, sql).map((row) => JSON.stringify(row))
        );
      const { rows, total } = world.host.call<{
        rows: readonly unknown[];
        total: number;
      }>("orders.list", { limit: 500 });
      return [
        ...PLAIN.flatMap(([{ source }, plain]) =>
          differing(`SELECT * FROM (${String(source)})`, plain)
        ),
        ...differing(
          `SELECT id, day, amount FROM (${String(claims.source)})`,
          CARD_MONEY
        ),
        ...(rows.length === total
          ? []
          : [`${String(rows.length)} orders are listed of ${String(total)}`]),
      ];
    },
  },
  {
    name: "Bugün and the day end say what the open day's lines and payments hold",
    check: (world) => {
      const [open] = all(
        world,
        "SELECT id FROM restaurant_business_day WHERE status = 'open' AND deleted_at IS NULL"
      );
      if (open === undefined) return [];
      const [plain] = all(
        world,
        `SELECT COUNT(DISTINCT CASE WHEN o.refund_of_id IS NULL THEN o.id END) AS orders, COALESCE(SUM(${TOTAL}), 0) AS sales
         FROM restaurant_order o, restaurant_order_line l WHERE l.order_id = o.id AND l.deleted_at IS NULL
           AND o.status = 'paid' AND o.deleted_at IS NULL AND +o.business_day_id = ?`,
        open.id
      );
      const { orders, sales } = world.host.call<TodayView>("dashboard.today");
      const [till] = world.host.call<{
        tills: readonly [{ sales: readonly { amount: number }[] }];
      }>("treasury.session.read").tills;
      const [taken] = all(
        world,
        "SELECT COALESCE(SUM(amount), 0) AS paid FROM restaurant_payment WHERE business_day_id = ?",
        open.id
      );
      const said = {
        orders,
        sales,
        paid: till.sales.reduce((sum, { amount }) => sum + amount, 0),
      };
      const held = { ...plain, ...taken };
      return JSON.stringify(said) === JSON.stringify(held)
        ? []
        : [`${JSON.stringify(said)} and ${JSON.stringify(held)}`];
    },
  },
  {
    name: "the day end takes the count the program itself expects",
    check: ({ refused }) => refused,
  },
];

const run =
  (kind: "cafe" | "restaurant") =>
  (steps: readonly WorldStep[], log?: (line: string) => void) =>
    runWorld<World>({
      steps,
      setup: setup(kind),
      exec: (world, { draws, op }) => (STEPS[op] as Step)(world, draws),
      invariants: INVARIANTS,
      teardown: ({ host }) => {
        host.close();
      },
      ...(log === undefined ? {} : { log }),
    });

const OPS = [
  ...["add", "add", "add", "add", "send", "send", "pay", "pay", "pay"],
  ...["out", "out", "arrive", "arrive", "redeem", "tips"],
  ...Object.keys(STEPS),
];

// S16: orders, what is taken back, given free, divided, moved, paid and refunded, in any order.
describe("S16: random worlds keep section 3.4's promises", () => {
  const count = Number(process.env["WORLDS"] ?? 200);
  const kinds = [
    ["restaurant", 0, OPS.filter((op) => op !== "redeem")],
    ["cafe", 1, OPS],
  ] as const;
  // In parts: a busy computer takes minutes over a hundred worlds, and each part has its own time.
  const PARTS = 4;
  it.each(
    kinds.flatMap(([kind, rest, ops]) =>
      Array.from({ length: PARTS }, (_, part) => ({ kind, rest, ops, part }))
    )
  )(
    "keeps every invariant in a $kind, part $part",
    ({ kind, rest, ops, part }) => {
      expect(
        checkWorlds({
          seeds: Array.from({ length: count }, (_, index) => index + 1).filter(
            (seed) => seed % 2 === rest && (seed >> 1) % PARTS === part
          ),
          length: 40,
          ops,
          run: run(kind),
        })
      ).toEqual([]);
    },
    300_000
  );

  it("did each of them", () => {
    expect(
      [
        "orders.line.add",
        "orders.send",
        "orders.line.change",
        "orders.line.drop",
        "orders.line.void",
        "orders.line.comp",
        "orders.line.price",
        "orders.discount",
        "orders.off",
        "orders.move-table",
        "orders.move-lines",
        "orders.merge",
        "orders.cancel",
        "billing.bill",
        "billing.pay",
        "billing.payment.reverse",
        "billing.payment.correct",
        "billing.refund",
        "billing.collect",
        "staff.tips.distribute",
        "staff.tips.takeBack",
        "delivery.out",
        "delivery.delivered",
        "delivery.returned",
        "delivery.float",
        "delivery.settle",
        "loyalty.redeem",
        "inventory.count.post",
        "core.undo",
        "treasury.session.close",
      ].filter((channel) => !done.has(channel))
    ).toEqual([]);
  });
});
