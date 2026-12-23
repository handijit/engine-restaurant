import type { SampleScript } from "@handijitcom/engine-kit/sqlite";
import { addDays } from "@handijitcom/date";
import type { PurchaseOrderDetail } from "@handijitcom/engine-restaurant";
import { buyable, ONE } from "@handijitcom/engine-restaurant";
import type { OrderView, SaleCard } from "@handijitcom/engine-restaurant";

import { CAFE_CARDS, FAST_FOOD_CARDS, RESTAURANT_CARDS } from "./cards";
import type { SampleCards } from "./cards";

type Values = Readonly<Record<string, unknown>>;
type Saved = { readonly id: string };
type Dish = Saved & { readonly name: string };

const kurus = (lira: number): number => Math.round(lira * 100);
/** "0,08" in `Qty4`. */
const amount = (text: string): number =>
  Math.round(Number(text.replace(",", ".")) * ONE);
/** "Bira 50 cl 220": the name, and the number it ends with. */
const nameAndNumber = (text: string): readonly [string, string] => {
  const at = text.lastIndexOf(" ");
  return [text.slice(0, at), text.slice(at + 1)];
};
/** "Çorbalar @Mutfak: …": the head, and the items after it. */
const headAndItems = (
  line: string,
  between: string
): readonly [string, readonly string[]] => {
  const at = line.indexOf(": ");
  return [line.slice(0, at), line.slice(at + 2).split(between)];
};
const phone = (number: number): string =>
  `+90532900${String(number).padStart(4, "0")}`;

const CARDS: Readonly<Record<string, SampleCards>> = {
  cafe: CAFE_CARDS,
  fast_food: FAST_FOOD_CARDS,
};
const HISTORY_DAYS = 7;
/** The first of the restaurant's materials are its meats. */
const COLD_MATERIALS = 10;
const SUPPLIER = "Örnek Gıda Toptan";
const FIRST_NAMES =
  "Ayşe Mehmet Zeynep Mustafa Elif Ahmet Fatma Emre Merve Burak".split(" ");
const LAST_NAMES =
  "Yılmaz Kaya Demir Çelik Şahin Yıldız Aydın Arslan Doğan Koç".split(" ");
const ZONES = [
  ["Moda", "Caferağa"],
  ["Fenerbahçe", "Kalamış"],
  ["Göztepe", "Caddebostan"],
  ["Erenköy", "Suadiye"],
  ["Bostancı", "Kozyatağı"],
  ["Acıbadem", "Koşuyolu"],
  ["Hasanpaşa", "Rasimpaşa"],
  ["Fikirtepe", "Eğitim"],
  ["Merdivenköy", "Sahrayıcedit"],
  ["İçerenköy", "Küçükbakkalköy"],
  ["Altıyol", "Osmanağa"],
  ["Feneryolu", "Zühtüpaşa"],
] as const;
const MEALS = [
  ["Hamburger Menü", "Hamburger", 270],
  ["Cheeseburger Menü", "Cheeseburger", 295],
  ["Double Burger Menü", "Double burger", 370],
  ["Tavuk Burger Menü", "Tavuk burger", 260],
  ["Et Döner Menü", "Et döner dürüm", 310],
  ["Tavuk Döner Menü", "Tavuk döner dürüm", 230],
  ["Nugget Menü", "Nugget 9'lu", 255],
  ["Kanat Menü", "Tavuk kanat 6'lı", 270],
] as const;

/** What comes to the table before what (`COURSES`). */
const COURSE_OF: Readonly<Record<string, string>> = {
  Çorbalar: "1",
  "Soğuk başlangıçlar": "1",
  "Ara sıcaklar": "1",
  Izgaralar: "2",
  Pideler: "2",
  "Ev yemekleri": "2",
};

/**
 * Örnek veri (engine document section 10): the kind of business's menu, recipes and people, a week
 * of closed days and a day that goes on, all through the engine's own operations.
 */
const RESTAURANT_SAMPLE: SampleScript<{ readonly kind: string | null }> = (
  call,
  { has, kind, on, today }
) => {
  // Before the kind is chosen there is no telling whose sample it is.
  if (kind === null) return;
  const cards = CARDS[kind] ?? RESTAURANT_CARDS;
  const rows = <Row extends Saved>(record: string): readonly Row[] =>
    call<{ rows: readonly Row[] }>(`${record}:list`, { limit: 200 }).rows;
  const add = (record: string, values: Values): string =>
    call<{ readonly row: Saved }>(`${record}:save`, values).row.id;
  const byName = (record: string): ReadonlyMap<string, string> =>
    new Map(
      rows<Saved & { name: string }>(record).map(({ id, name }) => [name, id])
    );
  /** The id of a card the sample itself has written. */
  const found = (map: ReadonlyMap<string, string>, name: string): string =>
    map.get(name) as string;
  // Every load picks the same dishes, tables and people.
  let turn = 0;
  const next = (count: number): number => {
    turn = (turn * 1_103 + 12_345) % 65_521;
    return turn % count;
  };
  const pick = <Item>(items: readonly Item[]): Item =>
    items[next(items.length)] as Item;

  // The menu.
  const stations = new Map(byName("kitchen.station"));
  for (const line of cards.menu) {
    const [, name] = headAndItems(line, ", ")[0].split(" @") as [
      string,
      string,
    ];
    if (!stations.has(name))
      stations.set(name, add("kitchen.station", { name, target_min: 20 }));
  }
  const optionsOf = new Map<string, string[]>();
  const readyGroups = byName("catalog.option-group");
  for (const [
    sort,
    { choices, groups, max, min, name },
  ] of cards.options.entries()) {
    const id =
      readyGroups.get(name) ??
      add("catalog.option-group", {
        name,
        min_select: min,
        max_select: max,
        sort,
        options: choices.map((choice) => {
          const [label, price] = nameAndNumber(choice);
          const isOut = label.startsWith("-");
          return {
            name: isOut ? `${label.slice(1)} çıkar` : label,
            price_delta: kurus(Number(price)),
            effect: isOut ? "remove" : min > 0 ? "choose" : "add",
            kitchen_label: isOut ? `${label.slice(1)} YOK` : "",
          };
        }),
      });
    for (const group of groups)
      optionsOf.set(group, [...(optionsOf.get(group) ?? []), id]);
  }
  const dishes: Dish[] = [];
  for (const [sort, line] of cards.menu.entries()) {
    const [head, items] = headAndItems(line, ", ");
    const [group, station] = head.split(" @") as [string, string];
    const groupId = add("catalog.group", {
      name: group,
      station: found(stations, station),
      course: COURSE_OF[group] ?? "0",
      sort,
    });
    const isAlcohol = group.startsWith("Alkollü");
    const options = optionsOf.get(group) ?? [];
    for (const [place, item] of items.entries()) {
      const [name, price] = nameAndNumber(item);
      const id = add("catalog.product", {
        name,
        group: groupId,
        price: kurus(Number(price)),
        option_groups: options,
        is_alcohol: isAlcohol,
        sort: place,
        pinned: place === 0,
      });
      dishes.push({ id, name });
    }
  }
  const dishIds = new Map(dishes.map(({ id, name }) => [name, id]));
  const meals =
    kind === "fast_food"
      ? ((group) =>
          MEALS.map(([name, main, price], sort) => {
            const choices = [
              ["Ana ürün", main, 0],
              ["Yan ürün", "Küçük patates", 0],
              ["Yan ürün", "Büyük patates", 25],
              ["İçecek", "Kola", 0],
              ["İçecek", "Ayran", 0],
            ] as const;
            return {
              id: add("catalog.menu", {
                name,
                group,
                price: kurus(price),
                sort,
                choices: choices.map(([part, dish, extra]) => ({
                  part,
                  product: found(dishIds, dish),
                  extra: kurus(extra),
                })),
              }),
              choices: [0, 1, 3].map((index) => {
                const [part, dish] = choices[index] as (typeof choices)[number];
                return { part, product: found(dishIds, dish) };
              }),
            };
          }))(
          add("catalog.group", {
            name: "Menüler",
            station: found(stations, "Mutfak"),
            sort: 0,
          })
        )
      : [];

  // The store room, filled the day before the week begins.
  const supplier = add("party.contact", {
    name: SUPPLIER,
    kind: "supplier",
    phone: phone(9_000),
  });
  const received: Values[] = [];
  // A restaurant keeps its meat apart.
  const cold =
    kind === "restaurant"
      ? add("inventory.warehouse", { name: "Soğuk oda" })
      : null;
  for (const [place, line] of cards.materials.entries()) {
    const [rest, critical] = nameAndNumber(line);
    const [named, price] = nameAndNumber(rest);
    const [name, unit] = nameAndNumber(named);
    const id = add("inventory.material", {
      name,
      unit,
      critical: amount(critical),
      vat_rate: 100,
      ...(cold !== null && place < COLD_MATERIALS ? { warehouse: cold } : {}),
    });
    received.push({
      material: id,
      // A few run low, so that Alınacaklar has something to say.
      qty: buyable(
        Math.round(amount(critical) * (place % 11 === 5 ? 0.9 : 6)),
        unit
      ),
      unitPrice: kurus(Number(price)) * 100,
      vatRate: 100,
    });
  }
  const materials = byName("inventory.material");
  for (const line of cards.recipes) {
    const [name, items] = headAndItems(line, " + ");
    add("recipes.recipe", {
      product: found(dishIds, name),
      lines: items.map((item) => {
        const [material, qty] = nameAndNumber(item);
        return { material: found(materials, material), qty: amount(qty) };
      }),
    });
  }
  on(addDays(today, -HISTORY_DAYS - 1), () => {
    call("inventory.receive", {
      supplier,
      docNo: "A-1024",
      lines: received,
    });
  });
  const orderOf = (rows: readonly Values[]): string =>
    call<{ id: string }>("inventory.order.save", {
      supplier,
      lines: rows.map(({ material, qty, unitPrice, vatRate }) => ({
        material,
        qty,
        unitPrice,
        vatRate,
      })),
    }).id;
  // Yesterday's order, of which the first line came this morning.
  on(addDays(today, -1), () => {
    const order = orderOf(received.slice(0, 3));
    const { lines } = call<PurchaseOrderDetail>("inventory.order.give", {
      order,
      version: call<PurchaseOrderDetail>("inventory.order.detail", { order })
        .version,
    });
    call("inventory.receive", {
      supplier,
      order,
      docNo: "A-1031",
      lines: received
        .slice(0, 1)
        .map((line) => ({ ...line, orderLine: lines[0]?.id })),
    });
  });

  // The people.
  const staff = (names: readonly string[], duty: string): readonly string[] =>
    names.map((name) => add("staff.employee", { name, duty }));
  const waiters = staff(
    kind === "restaurant"
      ? ["Can Aksoy", "Deniz Polat", "Ece Tunç", "Ozan Kurt"]
      : ["Can Aksoy", "Deniz Polat"],
    "waiter"
  );
  staff(["Selin Ateş"], "cashier");
  const couriers = has("delivery")
    ? staff(["Ali Kaya", "Hakan Er", "Yusuf Bal"], "courier")
    : [];
  // Every pair of names once, the first names taking turns.
  const customers = Array.from(
    { length: kind === "fast_food" ? 100 : 20 },
    (_, index) => {
      const round = Math.floor(index / FIRST_NAMES.length);
      return add("party.contact", {
        name: `${FIRST_NAMES[index % FIRST_NAMES.length] as string} ${LAST_NAMES[(index + round) % LAST_NAMES.length] as string}`,
        kind: "customer",
        phone: phone(index + 1),
      });
    }
  );
  const addresses = new Map<string, string>();
  if (kind === "fast_food") {
    for (const [index, neighborhoods] of ZONES.entries())
      add("delivery.zone", {
        name: `${neighborhoods[0]} bölgesi`,
        neighborhoods: neighborhoods.map((name) => ({ name })),
        min_order: kurus(index < 6 ? 150 : 250),
        fee: 0,
        eta_min: index < 6 ? 30 : 45,
      });
    for (const [index, contact] of customers.entries()) {
      const zone = ZONES[index % ZONES.length] as (typeof ZONES)[number];
      addresses.set(
        contact,
        add("party.address", {
          contact,
          label: "Ev",
          neighborhood: zone[index % zone.length],
          address: `Örnek Sok. No ${String(1 + (index % 40))} D ${String(1 + (index % 9))}`,
          district: "Kadıköy",
          city: "İstanbul",
        })
      );
    }
    for (const [name, values] of [
      [
        "Öğle indirimi",
        {
          kind: "percent",
          percent: 1_000,
          days: "12345",
          time_from: "12:00",
          time_to: "14:00",
          products: [found(dishIds, "Hamburger")],
        },
      ],
      [
        "3 al 2 öde",
        {
          kind: "buy_pay",
          buy: 3,
          pay: 2,
          products: [found(dishIds, "Tavuk döner dürüm")],
        },
      ],
    ] as const)
      add("pricing.promotion", { name, ...values });
  }
  if (has("loyalty"))
    add("loyalty.rule", {
      name: kind === "cafe" ? "Kahve kartı" : "Burger kartı",
      groups: [
        found(byName("catalog.group"), cards.menu[0]?.split(" @")[0] as string),
      ],
      stamps: 9,
      reward: dishes[0]?.id,
    });

  // The tables.
  const halls: readonly (readonly [string, number])[] = !has("floor")
    ? []
    : kind === "cafe"
      ? [["İç salon", 12]]
      : [
          ["İç salon", 14],
          ["Bahçe", 10],
        ];
  const readyHalls = has("floor")
    ? byName("floor.hall")
    : new Map<string, string>();
  for (const [sort, [name, count]] of halls.entries())
    call("floor.table.add-many", {
      hall: readyHalls.get(name) ?? add("floor.hall", { name, sort }),
      prefix: sort === 0 ? "Masa" : "Bahçe",
      first: 1,
      count,
      capacity: 4,
      shape: "square",
    });
  const tables = has("floor") ? rows("floor.table").map(({ id }) => id) : [];

  // The orders.
  const tenders = new Map(
    call<readonly (Saved & { kind: string })[]>("treasury.tenders").map(
      ({ id, kind: way }) => [way, id]
    )
  );
  // A way to pay the place has removed is taken in cash.
  const tender = (way: string): string =>
    tenders.get(way) ?? found(tenders, "cash");
  const dishLine = (): Values => {
    if (meals.length > 0 && next(2) === 0) {
      const { choices, id } = pick(meals);
      return { product: id, choices };
    }
    const { id } = pick(dishes);
    const options = call<SaleCard>("catalog.card", { product: id })
      .optionGroups.filter(({ min }) => min > 0)
      .map(({ options: asked }) => pick(asked).id);
    return { product: id, options, qty: (1 + next(2)) * ONE };
  };
  const taken = (open: Values, dishCount: number): OrderView => {
    let order = call<{ order: OrderView }>("orders.line.add", {
      order: null,
      open,
      line: dishLine(),
    }).order;
    for (let index = 1; index < dishCount; index += 1)
      ({ order } = call<{ order: OrderView }>("orders.line.add", {
        order: order.id,
        line: dishLine(),
      }));
    return call<{ order: OrderView }>("orders.send", { order: order.id }).order;
  };
  const ready = ({ lines }: OrderView): void => {
    const ids = lines
      .filter(({ status }) => status === "sent")
      .map(({ id }) => id);
    if (ids.length > 0) call("kitchen.mark", { lines: ids, status: "ready" });
  };
  const paymentsOf = ({ due }: OrderView, index: number): readonly Values[] => [
    index % 3 === 0
      ? { tender: tender("cash"), amount: due }
      : {
          tender: tender(index % 7 === 0 ? "meal_card" : "card"),
          amount: due,
          tip: index % 5 === 0 ? kurus(50) : 0,
        },
  ];
  const place = (index: number): Values => {
    const contactId =
      kind === "cafe" && index % 2 === 0
        ? (customers[index % customers.length] as string)
        : null;
    return tables.length > 0 && (kind === "restaurant" || index % 3 === 0)
      ? {
          kind: "table",
          tableId: tables[index % tables.length],
          guests: 1 + next(4),
          waiterId: waiters[index % waiters.length],
          contactId,
        }
      : { kind: "counter", contactId };
  };
  const clockAt = (minutes: number): string =>
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

  /** A packet, from the call to the door. */
  const packet = (index: number): Values => {
    const contactId = customers[(index * 7) % customers.length] as string;
    return {
      kind: "delivery",
      contactId,
      ...(index % 4 === 0
        ? {
            channel: "Yemeksepeti",
            externalRef: `YS-${String(turn)}-${String(index)}`,
          }
        : { channel: "Telefon" }),
      delivery: { address: addresses.get(contactId) },
    };
  };
  const pastDay = (day: string, difference: number): void => {
    for (let index = 0; index < 18; index += 1) {
      const start = 11 * 60 + index * 34;
      const isPacket =
        couriers.length > 0 && kind === "fast_food" && index % 3 === 1;
      let order: OrderView | undefined;
      on(
        day,
        () => {
          order = taken(isPacket ? packet(index) : place(index), 1 + next(4));
        },
        clockAt(start)
      );
      on(
        day,
        () => {
          const { id } = order as OrderView;
          ready(order as OrderView);
          if (isPacket)
            call("delivery.out", {
              orders: [id],
              courier: couriers[index % couriers.length],
            });
        },
        clockAt(start + 9 + next(12))
      );
      on(
        day,
        () => {
          const { id } = order as OrderView;
          const payments = paymentsOf(order as OrderView, index);
          if (isPacket) call("delivery.delivered", { order: id, payments });
          else call("billing.pay", { order: id, payments });
        },
        clockAt(start + 32)
      );
    }
    on(
      day,
      () => {
        if (has("delivery"))
          for (const { cash, delivered, id } of call<{
            couriers: readonly (Saved & { cash: number; delivered: number })[];
          }>("delivery.couriers").couriers)
            if (cash !== 0 || delivered > 0)
              call("delivery.settle", { courier: id, counted: cash });
        const { summary } = call<{
          tills: readonly [{ summary: { expected: number; session: Saved } }];
        }>("treasury.session.read").tills[0];
        call("treasury.session.close", {
          counts: [
            {
              sessionId: summary.session.id,
              counted: summary.expected + difference,
              note:
                difference === 0
                  ? null
                  : difference < 0
                    ? "Para üstü fazla verildi."
                    : "Para üstü eksik verildi.",
            },
          ],
        });
      },
      "23:30"
    );
  };
  // A place that has days of its own keeps them as they are: the sample adds none among them.
  const isNew =
    call<{ open: object | null }>("core.businessDay.state").open === null &&
    call<{ total: number }>("treasury.session.list", {}).total === 0;
  if (!isNew) return;
  on(
    addDays(today, -HISTORY_DAYS),
    () => {
      call("treasury.entry", {
        kind: "cash_in",
        tender: tender("cash"),
        amount: kurus(2_000),
        description: "Açılış parası",
      });
    },
    "10:00"
  );
  for (let back = HISTORY_DAYS; back > 0; back -= 1)
    pastDay(
      addDays(today, -back),
      // One day ends short and one over, as in any place.
      back === 3 ? -kurus(20) : back === 2 ? kurus(15) : 0
    );

  // The day that goes on: what is kept for later first, then what was ordered just now.
  if (kind === "restaurant")
    on(today, () => {
      for (const [index, [day, hour, guests]] of (
        [
          [0, "20:30", 4],
          [1, "19:30", 6],
          [1, "20:00", 2],
          [2, "13:00", 8],
          [2, "20:30", 4],
        ] as const
      ).entries())
        call("reservations.book", {
          contactId: customers[index],
          startsAt: `${addDays(today, day)}T${hour}`,
          minutes: 120,
          guests,
          tables: tables.slice(-1 - index, index === 0 ? undefined : -index),
        });
    });
  // Lunch on account, asked for in Borçlular.
  if (kind === "restaurant") {
    const { due, id } = taken({ ...place(5), contactId: customers[9] }, 2);
    call("billing.pay", {
      order: id,
      payments: [{ tender: tender("credit"), amount: due }],
    });
  }
  for (let index = 0; index < 4; index += 1) {
    const order = taken(place(index), 2);
    if (index === 0) ready(order);
    if (index === 1 && order.tables.length > 0)
      call("billing.bill", { order: order.id });
  }
  if (kind === "fast_food")
    for (const index of [1, 2]) {
      const order = taken(packet(index), 2);
      if (index === 1) {
        ready(order);
        call("delivery.out", { orders: [order.id], courier: couriers[0] });
      }
    }
};

export { RESTAURANT_SAMPLE };
