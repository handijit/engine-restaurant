import {
  column,
  defineSchema,
  defineTables,
} from "@handijitcom/engine-kit/sqlite";
import type { SchemaTable } from "@handijitcom/engine-kit/sqlite";
import {
  AUDIT_ACTIONS,
  DELIVERY_STEPS,
  OPTION_EFFECTS,
  ORDER_KINDS,
  ORDER_STATUSES,
  PREP_STATUSES,
  REASON_KINDS,
  RESERVATION_STATUSES,
  STOCK_EFFECTS,
  TABLE_SHAPES,
  TENDER_KINDS,
  TICKET_KINDS,
  TIP_RULES,
} from "@handijitcom/engine-restaurant";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "restaurant", prefix: "restaurant_" });

const valuesOf = <V extends string>(
  options: readonly { readonly value: V }[]
): readonly V[] => options.map(({ value }) => value);
const REASON_KIND_IDS = valuesOf(REASON_KINDS);
const STOCK_EFFECT_IDS = valuesOf(STOCK_EFFECTS);
const OPTION_EFFECT_IDS = valuesOf(OPTION_EFFECTS);
const TABLE_SHAPE_IDS = valuesOf(TABLE_SHAPES);
const ORDER_KIND_IDS = valuesOf(ORDER_KINDS);
const ORDER_STATUS_IDS = valuesOf(ORDER_STATUSES);
const PREP_STATUS_IDS = valuesOf(PREP_STATUSES);
const TICKET_KIND_IDS = valuesOf(TICKET_KINDS);
const TENDER_KIND_IDS = valuesOf(TENDER_KINDS);
const TIP_RULE_IDS = valuesOf(TIP_RULES);
const RESERVATION_STATUS_IDS = valuesOf(RESERVATION_STATUSES);
const AUDIT_ACTION_IDS = valuesOf(AUDIT_ACTIONS);

const {
  choice,
  day,
  flag,
  instant,
  key,
  list,
  object,
  optionalDay,
  optionalId,
  optionalInstant,
  optionalRef,
  optionalWhole,
  quantity,
  ref,
  required,
  scaled,
  signed,
  sortText,
  text,
  whole,
} = column;

/**
 * An index of the rows that have the column. Of one empty on nearly every row (what a line takes
 * back) a plain index looks useless to SQLite once it has counted, and every look-up reads it all.
 */
const whenSet = (...columns: readonly string[]): readonly string[] =>
  columns.map(
    (name) =>
      `CREATE INDEX $_${name}_idx ON $ (${name}) WHERE ${name} IS NOT NULL`
  );

/**
 * An order that is not closed. Asked by its status, which has an index: `closed_at IS NULL` says the
 * same and reads the orders of every year.
 */
const IS_OPEN = "status IN ('open', 'bill_requested')";

/** Section 3.1's tables in its order, by the module that writes them. */
const TABLES = {
  // core
  reason: {
    columns: {
      kind: choice(REASON_KIND_IDS),
      label: required,
      label_key: key("label"),
      stock_effect: choice(STOCK_EFFECT_IDS, "none"),
    },
    search: ["label"],
    unique: [["kind", "label_key"]],
  },
  audit_event: {
    class: "ledger",
    columns: {
      action: choice(AUDIT_ACTION_IDS),
      business_day_id: optionalRef("restaurant_business_day"),
      order_id: optionalId,
      line_id: optionalId,
      table_id: optionalId,
      amount: signed("kurus"),
      reason_id: optionalRef("restaurant_reason"),
      // As it was said then: the reason may be renamed or removed.
      reason: text,
      note: text,
      staff_id: optionalRef("employee_staff"),
      at: instant,
    },
    index: [["business_day_id", "action"], ["at"]],
    raw: whenSet("order_id"),
  },
  business_day: {
    columns: {
      business_date: day,
      status: choice(["open", "closed"]),
      opened_at: instant,
      closed_at: optionalInstant,
      // What the closing counted, as it was then.
      totals_json: object,
      // The till's own closing, its count in it.
      session_id: optionalRef("treasury_session"),
    },
    unique: [["business_date"]],
    // One day is open at a time.
    raw: [
      "CREATE UNIQUE INDEX $_open_idx ON $ (status) WHERE status = 'open' AND deleted_at IS NULL",
    ],
    checks: ["(status = 'closed') = (closed_at IS NOT NULL)"],
  },
  // kitchen
  station: {
    columns: {
      name: required,
      name_key: key("name"),
      target_min: optionalWhole("$ BETWEEN 1 AND 240"),
      active: flag(true),
    },
    search: ["name"],
    unique: [["name_key"]],
  },
  // catalog
  group_profile: {
    columns: {
      product_group_id: ref("product_group"),
      // The group's name again, for the list's search.
      name: required,
      station_id: optionalRef("restaurant_station"),
      // What a dish of it waits for at a table (`COURSES`).
      course: whole("$ BETWEEN 0 AND 3", 0),
      sort: whole("$ >= 0", 0),
      visible: flag(true),
    },
    search: ["name"],
    unique: [["product_group_id"]],
  },
  product_profile: {
    columns: {
      product_id: ref("product_product"),
      // Free among the live cards; a removed one keeps its own, so no index says so.
      name_key: required,
      is_menu: flag(),
      has_portions: flag(),
      short_name: text,
      kitchen_name: text,
      station_id: optionalRef("restaurant_station"),
      sort: whole("$ >= 0", 0),
      pinned: flag(),
      // The business day it ran out on; on any other day it is there again.
      sold_out_on: optionalDay,
      allergens_json: list,
      is_alcohol: flag(),
    },
    unique: [["product_id"]],
    index: [["name_key"]],
    checks: ["is_menu = 0 OR is_alcohol = 0"],
  },
  portion: {
    columns: {
      product_id: ref("product_product"),
      // Empty: the one portion of a product that has no others.
      name: text,
      name_key: key("name"),
      price: scaled("kurus"),
      // The day the price began, for the price list (YASAL.md).
      price_from: day,
      recipe_factor: quantity,
      sort: whole("$ >= 0", 0),
    },
    unique: [["product_id", "name_key"]],
    index: [["product_id", "sort"]],
  },
  option_group: {
    columns: {
      name: required,
      name_key: key("name"),
      min_select: whole("$ >= 0", 0),
      max_select: whole("$ >= 1", 1),
      sort: whole("$ >= 0", 0),
    },
    search: ["name"],
    unique: [["name_key"]],
    checks: ["min_select <= max_select"],
  },
  option: {
    columns: {
      group_id: ref("restaurant_option_group"),
      name: required,
      name_key: key("name"),
      price_delta: signed("kurus"),
      effect: choice(OPTION_EFFECT_IDS),
      kitchen_label: text,
      sort: whole("$ >= 0", 0),
    },
    unique: [["group_id", "name_key"]],
  },
  product_option_group: {
    columns: {
      product_id: ref("product_product"),
      group_id: ref("restaurant_option_group"),
      sort: whole("$ >= 0", 0),
    },
    unique: [["product_id", "group_id"]],
    index: [["group_id"]],
  },
  menu_component: {
    columns: {
      menu_product_id: ref("product_product"),
      part: required,
      part_key: key("part"),
      product_id: ref("product_product"),
      extra: scaled("kurus"),
      sort: whole("$ >= 0", 0),
    },
    unique: [["menu_product_id", "part_key", "product_id"]],
    index: [["product_id"]],
  },
  note_preset: {
    columns: {
      text: required,
      text_key: key("text"),
      product_group_id: optionalRef("product_group"),
      sort: whole("$ >= 0", 0),
    },
    search: ["text"],
    unique: [["text_key", "IFNULL(product_group_id, '')"]],
  },
  // floor
  hall: {
    columns: {
      name: required,
      name_key: key("name"),
      sort: whole("$ >= 0", 0),
      active: flag(true),
    },
    search: ["name"],
    unique: [["name_key"]],
  },
  table: {
    columns: {
      hall_id: ref("restaurant_hall"),
      name: required,
      name_key: key("name"),
      // "Masa 2" before "Masa 10".
      name_sort: sortText,
      capacity: whole("$ >= 1", 4),
      // The square of the plan it stands on.
      x: whole("$ >= 0", 0),
      y: whole("$ >= 0", 0),
      shape: choice(TABLE_SHAPE_IDS, "square"),
      resource_id: ref("scheduling_resource"),
      active: flag(true),
    },
    search: ["name"],
    unique: [["hall_id", "name_key"], ["resource_id"]],
  },
  // orders
  order: {
    columns: {
      business_day_id: ref("restaurant_business_day"),
      // The day's own number, from 1 without a gap.
      no: whole("$ >= 1"),
      kind: choice(ORDER_KIND_IDS),
      status: choice(ORDER_STATUS_IDS, "open"),
      guests: optionalWhole("$ >= 1"),
      waiter_id: optionalRef("employee_staff"),
      contact_id: optionalRef("party_contact"),
      // The invoice its customer was written with, when nobody was on it before.
      named_by_invoice_id: optionalId,
      // Where it came from; empty: here.
      channel: text,
      external_ref: text,
      note: text,
      opened_at: instant,
      closed_at: optionalInstant,
      merged_into_id: optionalRef("restaurant_order"),
      // What gives back a part of a paid order: written on the day it is given back.
      refund_of_id: optionalRef("restaurant_order"),
    },
    unique: [["business_day_id", "no"]],
    // The first has what counting the orders of years asks: a wide row is read only to be shown.
    index: [
      ["status", "business_day_id", "deleted_at", "id", "no"],
      ["opened_at", "no"],
    ],
    raw: [
      ...whenSet("contact_id", "refund_of_id"),
      "CREATE UNIQUE INDEX $_external_idx ON $ (channel, external_ref) WHERE external_ref <> '' AND deleted_at IS NULL",
    ],
    checks: ["(status IN ('open','bill_requested')) = (closed_at IS NULL)"],
  },
  order_table: {
    columns: {
      order_id: ref("restaurant_order"),
      table_id: ref("restaurant_table"),
      joined_at: instant,
      released_at: optionalInstant,
    },
    index: [["order_id"], ["table_id"]],
    // A table has one open order.
    raw: [
      "CREATE UNIQUE INDEX $_open_idx ON $ (table_id) WHERE released_at IS NULL AND deleted_at IS NULL",
    ],
  },
  order_line: {
    columns: {
      order_id: ref("restaurant_order"),
      sort: whole("$ >= 0", 0),
      // Empty on what is asked for bringing it.
      product_id: optionalRef("product_product"),
      portion_id: optionalRef("restaurant_portion"),
      // As they were when it was ordered: the card may change.
      name: required,
      portion: text,
      kitchen_name: required,
      station_id: optionalRef("restaurant_station"),
      tax_rate: whole("$ BETWEEN 0 AND 10000"),
      is_alcohol: flag(),
      options_json: list,
      // A menu's dish: the menu's own line has the price.
      menu_line_id: optionalRef("restaurant_order_line"),
      part: text,
      // Below zero on the line that takes a sent one back.
      qty: signed("qty4"),
      // The portion's price without its options: what a campaign is taken off.
      base_price: scaled("kurus"),
      list_price: scaled("kurus"),
      unit_price: scaled("kurus"),
      amount: signed("kurus"),
      // All that is taken off, the campaign's part of it apart.
      discount: signed("kurus"),
      campaign_id: optionalId,
      campaign: text,
      campaign_amount: signed("kurus"),
      is_comp: flag(),
      note: text,
      course: whole("$ BETWEEN 0 AND 3", 0),
      held: flag(),
      // The moment a campaign's hours are read at.
      ordered_at: instant,
      prep_status: choice(PREP_STATUS_IDS, "draft"),
      sent_at: optionalInstant,
      // Its station's target when it was sent: a target set later is of later dishes.
      target_min: optionalWhole("$ BETWEEN 1 AND 240"),
      ready_at: optionalInstant,
      served_at: optionalInstant,
      void_of_id: optionalRef("restaurant_order_line"),
      reason_id: optionalRef("restaurant_reason"),
    },
    index: [
      ["order_id", "sort"],
      ["product_id"],
      ["prep_status", "station_id"],
      ["void_of_id"],
      ["menu_line_id"],
    ],
    checks: [
      "qty <> 0",
      "(qty < 0) = (void_of_id IS NOT NULL)",
      "prep_status = 'draft' OR sent_at IS NOT NULL",
    ],
    raw: [
      ...whenSet("void_of_id", "menu_line_id"),
      // A campaign takes off few of the lines: their report reads those alone, and only here.
      `CREATE INDEX $_campaign_idx ON $ (order_id, campaign, name, qty, amount, discount, campaign_amount, is_comp)
        WHERE campaign_amount <> 0 AND deleted_at IS NULL`,
    ],
  },
  // kitchen
  kitchen_ticket: {
    columns: {
      order_id: ref("restaurant_order"),
      station_id: ref("restaurant_station"),
      kind: choice(TICKET_KIND_IDS),
      seq: whole("$ >= 1"),
      // What the slip says; it is printed from this whatever becomes of the order.
      header_json: object,
      lines_json: list,
      at: instant,
      printed_at: optionalInstant,
      printer: text,
      print_error: text,
    },
    unique: [["order_id", "station_id", "seq"]],
    raw: ["CREATE INDEX $_waiting_idx ON $ (at) WHERE printed_at IS NULL"],
  },
  // billing
  tender: {
    columns: {
      name: required,
      name_key: key("name"),
      kind: choice(TENDER_KIND_IDS),
      // What the bank or the card company keeps of it (`Pct2`).
      commission: whole("$ BETWEEN 0 AND 10000", 0),
      opens_drawer: flag(),
      sort: whole("$ >= 0", 0),
    },
    search: ["name"],
    unique: [["name_key"]],
  },
  payment: {
    class: "ledger",
    columns: {
      business_day_id: ref("restaurant_business_day"),
      order_id: ref("restaurant_order"),
      tender_id: ref("restaurant_tender"),
      // Below zero on what is given back and on the row that takes a payment back.
      amount: signed("kurus"),
      // The staff's money: no part of what the order comes to.
      tip: signed("kurus"),
      // What the way to pay kept of it when it was taken (`Pct2`): a rate set later is of later payments.
      commission: whole("$ BETWEEN 0 AND 10000", 0),
      // The cash handed over; the rest of it is the change.
      given: scaled("kurus"),
      // Whose share of a divided bill it is.
      share: text,
      // Whose debt it is, of what is left on account.
      account_id: optionalRef("party_account"),
      treasury_movement_id: optionalRef("treasury_movement"),
      tip_movement_id: optionalRef("treasury_movement"),
      reverses_id: optionalRef("restaurant_payment"),
      reason: text,
      at: instant,
    },
    // The second has what the report of the ways to pay adds up: it reads no payment itself.
    index: [["order_id"], ["business_day_id", "tender_id", "amount", "tip"]],
    raw: [
      ...whenSet("reverses_id", "account_id"),
      // What the staff still wait for is summed over every year the place has been open.
      "CREATE INDEX $_tip_idx ON $ (tip) WHERE tip <> 0",
    ],
  },
  bill: {
    class: "ledger",
    columns: {
      order_id: ref("restaurant_order"),
      kind: choice(["bill", "address"]),
      seq: whole("$ >= 1"),
      // What the paper says; it is printed from this whatever becomes of the order.
      data_json: object,
      at: instant,
    },
    unique: [["order_id", "kind", "seq"]],
  },
  tip_share: {
    class: "ledger",
    columns: {
      business_day_id: ref("restaurant_business_day"),
      staff_id: ref("employee_staff"),
      rule: choice(TIP_RULE_IDS),
      worked_min: optionalWhole("$ > 0"),
      amount: signed("kurus"),
      treasury_movement_id: ref("treasury_movement"),
      reverses_id: optionalRef("restaurant_tip_share"),
      at: instant,
    },
    index: [["business_day_id"], ["staff_id"]],
    raw: whenSet("reverses_id"),
  },
  // delivery
  delivery_zone: {
    columns: {
      name: required,
      name_key: key("name"),
      min_order: scaled("kurus"),
      fee: scaled("kurus"),
      eta_min: optionalWhole("$ BETWEEN 5 AND 240"),
    },
    search: ["name"],
    unique: [["name_key"]],
  },
  zone_neighborhood: {
    columns: {
      zone_id: ref("restaurant_delivery_zone"),
      name: required,
      name_key: key("name"),
      // Said where another place has a neighbourhood of the same name.
      district: text,
      district_key: key("district"),
      city: text,
      city_key: key("city"),
      sort: whole("$ >= 0", 0),
    },
    unique: [["zone_id", "name_key", "district_key", "city_key"]],
    index: [["name_key"]],
  },
  courier_settlement: {
    class: "ledger",
    columns: {
      business_day_id: ref("restaurant_business_day"),
      courier_id: ref("employee_staff"),
      expected: signed("kurus"),
      counted: signed("kurus"),
      difference: signed("kurus"),
      out_movement_id: optionalRef("treasury_movement"),
      in_movement_id: optionalRef("treasury_movement"),
      difference_movement_id: optionalRef("treasury_movement"),
      // What the paper says of the orders they brought.
      data_json: object,
      reverses_id: optionalRef("restaurant_courier_settlement"),
      at: instant,
    },
    index: [["business_day_id"], ["courier_id"]],
    raw: whenSet("reverses_id"),
  },
  delivery: {
    columns: {
      business_day_id: ref("restaurant_business_day"),
      order_id: ref("restaurant_order"),
      // Empty on one the customer fetches.
      address_id: optionalRef("party_contact_address"),
      // As it was written on the order: the customer may move.
      address: text,
      address_note: text,
      zone_id: optionalRef("restaurant_delivery_zone"),
      status: choice(DELIVERY_STEPS, "waiting"),
      courier_id: optionalRef("employee_staff"),
      due_at: optionalInstant,
      out_at: optionalInstant,
      delivered_at: optionalInstant,
      // The courier's account it was handed over with.
      settlement_id: optionalRef("restaurant_courier_settlement"),
    },
    unique: [["order_id"]],
    index: [["status"]],
    checks: [
      "(status = 'delivered') = (delivered_at IS NOT NULL)",
      "status <> 'on_the_way' OR courier_id IS NOT NULL",
    ],
    raw: whenSet("courier_id", "settlement_id"),
  },
  // party
  // What the place writes about its customers beside the card's own fields.
  contact_profile: {
    columns: {
      contact_id: ref("party_contact"),
      custom_json: object,
      custom_search: text,
    },
    unique: [["contact_id"]],
  },
  // reservations
  reservation: {
    columns: {
      contact_id: ref("party_contact"),
      starts_at: required,
      minutes: whole("$ BETWEEN 15 AND 1440"),
      guests: whole("$ >= 1"),
      status: choice(RESERVATION_STATUS_IDS, "booked"),
      note: text,
      // What keeps its tables; empty until a table is chosen.
      appointment_id: optionalRef("scheduling_appointment"),
      order_id: optionalRef("restaurant_order"),
    },
    index: [["starts_at"], ["contact_id"]],
    raw: whenSet("order_id"),
  },
  reservation_table: {
    columns: {
      reservation_id: ref("restaurant_reservation"),
      table_id: ref("restaurant_table"),
      sort: whole("$ >= 0", 0),
    },
    unique: [["reservation_id", "table_id"]],
    index: [["table_id"]],
  },
  // inventory
  material_profile: {
    columns: {
      product_id: ref("product_product"),
      // Made here from other materials: what it is made of leaves the stock, not itself.
      is_made: flag(),
      // Where a dish takes it from and what comes of it goes; empty: the first depot.
      warehouse_id: optionalRef("stock_warehouse"),
    },
    unique: [["product_id"]],
  },
  material_pack: {
    columns: {
      material_id: ref("product_product"),
      // What it is bought in: a case, a tin.
      name: required,
      name_key: key("name"),
      // How much of the material's own unit is in one.
      factor: quantity,
      sort: whole("$ >= 0", 0),
    },
    unique: [["material_id", "name_key"]],
  },
  goods: {
    columns: {
      kind: choice(["receipt", "return"]),
      contact_id: optionalRef("party_contact"),
      // The supplier's own number of the paper.
      doc_no: text,
      doc_key: key("doc_no"),
      date: day,
      note: text,
      total: scaled("kurus"),
      document_id: optionalId,
      payment_movement_id: optionalRef("treasury_movement"),
      // What is sent back, of which receipt.
      return_of_id: optionalRef("restaurant_goods"),
      // The order to the supplier it came of.
      order_id: optionalId,
      reversed_at: optionalInstant,
      reverse_reason: text,
    },
    index: [["deleted_at", "date"]],
    raw: whenSet("contact_id", "return_of_id", "order_id"),
  },
  goods_line: {
    columns: {
      goods_id: ref("restaurant_goods"),
      sort: whole("$ >= 0", 0),
      material_id: ref("product_product"),
      // As it is on the paper: how many of what, and for how much.
      pack: text,
      factor: quantity,
      qty: quantity,
      unit_price: scaled("price4"),
      vat_rate: whole("$ BETWEEN 0 AND 10000"),
      // With its VAT, and how much of it that is.
      total: scaled("kurus"),
      vat: scaled("kurus"),
      // What one of the material's own unit cost, without VAT.
      unit_cost: scaled("price4"),
      lot_id: optionalRef("stock_lot"),
      warehouse_id: ref("stock_warehouse"),
      return_of_id: optionalRef("restaurant_goods_line"),
    },
    index: [["goods_id"], ["material_id"]],
    raw: whenSet("return_of_id"),
  },
  count: {
    columns: {
      warehouse_id: ref("stock_warehouse"),
      status: choice(["open", "posted", "reversed", "cancelled"], "open"),
      started_at: instant,
      posted_at: optionalInstant,
    },
    index: [["started_at"]],
    // A depot is counted once at a time.
    raw: [
      "CREATE UNIQUE INDEX $_open_idx ON $ (warehouse_id) WHERE status = 'open' AND deleted_at IS NULL",
    ],
  },
  count_line: {
    columns: {
      count_id: ref("restaurant_count"),
      material_id: ref("product_product"),
      // What the records said when it was counted: what is sold after that is no difference.
      expected: signed("qty4"),
      counted: whole("$ >= 0"),
      unit_cost: scaled("price4"),
      at: instant,
    },
    unique: [["count_id", "material_id"]],
  },
  // recipes
  recipe: {
    columns: {
      // A dish, or a material that is made here.
      product_id: ref("product_product"),
      // Empty: of every portion, each by its own share.
      portion_id: optionalRef("restaurant_portion"),
      // How much of it the lines make.
      yield_qty: quantity,
    },
    unique: [["product_id", "IFNULL(portion_id, '')"]],
  },
  recipe_line: {
    columns: {
      recipe_id: ref("restaurant_recipe"),
      material_id: ref("product_product"),
      qty: quantity,
      waste_pct: whole("$ BETWEEN 0 AND 10000", 0),
      sort: whole("$ >= 0", 0),
    },
    unique: [["recipe_id", "material_id"]],
    index: [["material_id"]],
  },
  option_recipe_delta: {
    columns: {
      option_id: ref("restaurant_option"),
      material_id: ref("product_product"),
      // Below zero: left out of the dish.
      qty: signed("qty4"),
      sort: whole("$ >= 0", 0),
    },
    unique: [["option_id", "material_id"]],
    index: [["material_id"]],
    checks: ["qty <> 0"],
  },
  consumption: {
    class: "ledger",
    columns: {
      business_day_id: ref("restaurant_business_day"),
      order_line_id: ref("restaurant_order_line"),
      material_id: ref("product_product"),
      lot_id: optionalRef("stock_lot"),
      // The depot it was taken from: what goes back goes back there.
      warehouse_id: ref("stock_warehouse"),
      kind: choice(["sale", "split", "return", "waste"]),
      // Below zero on what goes back, or goes to another line.
      qty: signed("qty4"),
      cost: signed("kurus"),
      // Empty of what no lot fit to use held: the dish was made, the stock says nothing of it.
      stock_movement_id: optionalRef("stock_movement"),
      is_recorded: flag(true),
      at: instant,
    },
    // The cost beside the line and its day: a report of the dishes asks it of every line sold.
    index: [
      ["order_line_id", "cost"],
      ["material_id"],
      ["business_day_id", "order_line_id", "cost"],
    ],
  },
  // loyalty
  stamp_rule: {
    columns: {
      name: required,
      name_key: key("name"),
      stamps: whole("$ BETWEEN 1 AND 100"),
      reward_id: ref("product_product"),
      active: flag(true),
    },
    search: ["name"],
    unique: [["name_key"]],
  },
  stamp_rule_group: {
    columns: {
      rule_id: ref("restaurant_stamp_rule"),
      product_group_id: ref("product_group"),
      sort: whole("$ >= 0", 0),
    },
    unique: [["rule_id", "product_group_id"]],
  },
  stamp: {
    class: "ledger",
    columns: {
      // The day it was written on: what a refund takes back is not of the sale's day.
      business_day_id: ref("restaurant_business_day"),
      contact_id: ref("party_contact"),
      rule_id: ref("restaurant_stamp_rule"),
      order_id: ref("restaurant_order"),
      // The gift it was spent on.
      line_id: optionalId,
      kind: choice(["earned", "taken_back", "spent", "given_back"]),
      delta: signed(),
      at: instant,
    },
    index: [
      ["contact_id", "rule_id"],
      ["order_id"],
      ["rule_id"],
      ["business_day_id"],
    ],
    raw: whenSet("line_id"),
  },
} satisfies Readonly<Record<string, SchemaTable>>;

/** The first step's tables, as they were published: this step never changes. */
const { sql: RESTAURANT_SCHEMA_V1_SQL } = defineSchema(ENGINE.prefix, TABLES);

/** The third step's: the tills a day's end counted, which its date no longer tells. */
const THIRD = defineTables(ENGINE.prefix, {
  business_day_till: {
    columns: {
      business_day_id: ref("restaurant_business_day"),
      session_id: ref("treasury_session"),
    },
    unique: [["session_id"]],
    index: [["business_day_id"]],
  },
});

/** How many of each line a payment is for, by the line, of a bill divided by its dishes. */
const items_json = object;
/** The line written against a dish that a material came back, or was thrown away, with. */
const void_id = optionalRef("restaurant_order_line");
/** What is taken off an order as a whole: a share (`Pct2`) or an amount, never both. */
const off_rate = optionalWhole("$ BETWEEN 1 AND 10000");
const off_amount = optionalWhole("$ >= 1");
/** A line's part of it, which its `discount` has in it. */
const order_off = signed("kurus");

/** The engine's tables (engine document section 3.1), as every step has left them. */
const NOW = defineSchema(ENGINE.prefix, {
  ...TABLES,
  order: {
    ...TABLES.order,
    columns: { ...TABLES.order.columns, off_rate, off_amount },
  },
  order_line: {
    ...TABLES.order_line,
    columns: { ...TABLES.order_line.columns, order_off },
  },
  payment: {
    ...TABLES.payment,
    columns: { ...TABLES.payment.columns, items_json },
  },
  consumption: {
    ...TABLES.consumption,
    columns: { ...TABLES.consumption.columns, void_id },
  },
});
const RESTAURANT_TABLE = Object.freeze({ ...NOW.table, ...THIRD.table });
const RESTAURANT_TABLES = Object.freeze([...NOW.tables, ...THIRD.tables]);

/**
 * What an order came to, and what its campaigns took off, are read from the indexes of its lines
 * alone: a report over a year would fetch the lines themselves from all over the file.
 */
const RESTAURANT_SCHEMA_V2_SQL = `DROP INDEX ${ENGINE.prefix}order_line_i1_idx;
CREATE INDEX ${ENGINE.prefix}order_line_sum_idx ON ${ENGINE.prefix}order_line
  (order_id, sort, deleted_at, is_comp, amount, discount, campaign_amount, tax_rate);
DROP INDEX ${ENGINE.prefix}order_line_campaign_idx;
CREATE INDEX ${ENGINE.prefix}order_line_campaign_idx ON ${ENGINE.prefix}order_line
  (order_id, campaign, name, qty, amount, discount, campaign_amount, is_comp, deleted_at, id)
  WHERE campaign_amount <> 0 AND deleted_at IS NULL;`;

/**
 * A date may be closed more than once: what is sold after its end is still that date's. Until here
 * a date had one end, so the tills closed for it are the ones it counted.
 */
const RESTAURANT_SCHEMA_V3_SQL = `DROP INDEX ${ENGINE.prefix}business_day_u1_idx;
CREATE INDEX ${ENGINE.prefix}business_day_date_idx ON ${ENGINE.prefix}business_day (business_date, id);
${THIRD.sql}
INSERT INTO ${ENGINE.prefix}business_day_till (id, created_at, updated_at, business_day_id, session_id)
  SELECT s.id, d.closed_at, d.closed_at, d.id, s.id
    FROM ${ENGINE.prefix}business_day d JOIN treasury_session s ON s.closing_date = d.business_date AND s.deleted_at IS NULL
    JOIN treasury_account a ON a.id = s.account_id AND a.kind = 'cash' AND a.owner_type IS NULL
    WHERE d.status = 'closed' AND d.deleted_at IS NULL;
ALTER TABLE ${ENGINE.prefix}payment ADD COLUMN items_json ${items_json.sql};
ALTER TABLE ${ENGINE.prefix}consumption ADD COLUMN void_id ${void_id.sql};
ALTER TABLE ${ENGINE.prefix}order ADD COLUMN off_rate ${off_rate.sql.replaceAll("$", "off_rate")};
ALTER TABLE ${ENGINE.prefix}order ADD COLUMN off_amount ${off_amount.sql.replaceAll("$", "off_amount")};
ALTER TABLE ${ENGINE.prefix}order_line ADD COLUMN order_off ${order_off.sql} DEFAULT 0;
UPDATE ${ENGINE.prefix}consumption SET void_id = (SELECT l.id FROM ${ENGINE.prefix}order_line l
    WHERE l.void_of_id = ${ENGINE.prefix}consumption.order_line_id
      AND l.created_at <= ${ENGINE.prefix}consumption.created_at ORDER BY l.created_at DESC, l.id DESC LIMIT 1)
  WHERE kind IN ('return', 'waste')
    AND business_day_id IN (SELECT id FROM ${ENGINE.prefix}business_day WHERE status = 'open');`;

const SETTING_TABLE = RESTAURANT_TABLE.setting;

export {
  IS_OPEN,
  ENGINE,
  RESTAURANT_SCHEMA_V1_SQL,
  RESTAURANT_SCHEMA_V2_SQL,
  RESTAURANT_SCHEMA_V3_SQL,
  RESTAURANT_TABLE,
  RESTAURANT_TABLES,
  SETTING_TABLE,
};
