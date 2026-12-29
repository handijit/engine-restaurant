import {
  customFieldProblemsOf,
  isCustomFieldError,
  parseCustomValues,
} from "@handijitcom/domain-custom-field";
import { uniqueKey } from "@handijitcom/data";
import type { TableDefinition } from "@handijitcom/data";
import type {
  AddressId,
  Contact,
  ContactId,
  MovementId,
} from "@handijitcom/domain-party";
import {
  contactRecordService,
  PARTY_MODULE,
} from "@handijitcom/domain-party/sqlite";
import type { ContactRecordService } from "@handijitcom/domain-party/sqlite";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  inClause,
  operation,
  operationTable,
  tableView,
  textOf,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  ADDRESS,
  CONTACT,
  omit,
  restaurantError,
} from "@handijitcom/engine-restaurant";
import type { MergePreview } from "@handijitcom/engine-restaurant";
import { z } from "zod";

import type { Accounts } from "../account";
import { keptBy } from "../card-follow";
import { createCharges } from "../charges";
import { accept, day, id, kurus, nothing } from "../input";
import type { RestaurantWorld } from "../world";

/** What keeps the card it names, by what the user knows it as. */
type Paper = { readonly name: string; readonly sql: string };
const DEBT = "borç hareketi";
const PAPERS: readonly Paper[] = [
  {
    name: DEBT,
    sql: `SELECT 1 FROM party_movement m JOIN party_account a ON a.id = m.account_id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL`,
  },
  {
    name: "fatura",
    sql: `SELECT 1 FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL AND d.deleted_at IS NULL AND d.type <> 'purchase_order'`,
  },
  {
    name: "tedarikçi siparişi",
    sql: `SELECT 1 FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL AND d.deleted_at IS NULL`,
  },
  {
    name: "sipariş",
    sql: "SELECT 1 FROM restaurant_order WHERE contact_id = ? AND deleted_at IS NULL",
  },
  {
    name: "rezervasyon",
    sql: "SELECT 1 FROM restaurant_reservation WHERE contact_id = ? AND deleted_at IS NULL",
  },
];

type Owing = {
  readonly balance: number;
  readonly name: string;
  readonly version: number;
};

/** What a merge moves, as the user knows it. */
const MOVED = [
  {
    label: "Sipariş",
    sql: "SELECT COUNT(*) AS count FROM restaurant_order WHERE contact_id = ? AND deleted_at IS NULL",
  },
  {
    label: "Rezervasyon",
    sql: "SELECT COUNT(*) AS count FROM restaurant_reservation WHERE contact_id = ? AND deleted_at IS NULL",
  },
  {
    label: "Borç hareketi",
    sql: `SELECT COUNT(*) AS count FROM party_movement m JOIN party_account a ON a.id = m.account_id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL`,
  },
  {
    label: "Fatura ve tedarikçi siparişi",
    sql: `SELECT COUNT(*) AS count FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL AND d.deleted_at IS NULL`,
  },
  {
    label: "Adres",
    sql: "SELECT COUNT(*) AS count FROM party_contact_address WHERE contact_id = ? AND deleted_at IS NULL",
  },
  {
    label: "Damga kaydı",
    sql: "SELECT COUNT(*) AS count FROM restaurant_stamp WHERE contact_id = ? AND deleted_at IS NULL",
  },
] as const;

const contactService = ({
  clock,
  data,
  program,
  services: { cards: follow, party },
}: RestaurantWorld): ContactRecordService => {
  const cards = contactRecordService(party, {
    context: data,
    today: clock.today,
    keyedBy: "contact",
    kinds: { customer: { kind: "customer" }, supplier: { kind: "supplier" } },
    // Who works here has a card too, and is nobody's customer.
    extension: {
      select: `(SELECT d.business_date FROM restaurant_order o
        JOIN restaurant_business_day d ON d.id = o.business_day_id
        WHERE o.contact_id = c.id AND o.status IN ('open', 'bill_requested', 'paid')
          AND o.refund_of_id IS NULL AND o.deleted_at IS NULL
        ORDER BY o.opened_at DESC LIMIT 1) AS last_order,
        f.custom_json AS custom`,
      from: `JOIN party_contact w ON w.id = c.id AND w.kind <> 'employee'
        LEFT JOIN restaurant_contact_profile f ON f.contact_id = c.id AND f.deleted_at IS NULL`,
      search: "COALESCE(f.custom_search, '')",
      read: ({ custom, last_order }) => ({
        last_order,
        custom: parseCustomValues((custom ?? "{}") as string),
      }),
    },
  });
  /** The address a spreadsheet brings with a card joins the card's own, once. */
  const deliverTo = (
    contactId: ContactId,
    address: string,
    values: Readonly<Record<string, unknown>>
  ): void => {
    const isKnown = party.addresses
      .list(contactId)
      .some((one) => uniqueKey(one.address) === uniqueKey(address));
    if (isKnown) return;
    party.addresses.save({
      contactId,
      label: "Ev",
      neighborhood: textOf(values["delivery_neighborhood"]),
      address,
      district: textOf(values["district"]),
      city: textOf(values["city"]),
      accessNote: textOf(values["delivery_note"]),
      isDelivery: true,
    });
  };
  /** Refused while something of the place names it. */
  const refuseUsed = (id: string, papers: readonly Paper[] = PAPERS): void => {
    const used = papers.find(
      ({ sql }) => data.db.prepare(`${sql} LIMIT 1`).get(id) !== undefined
    );
    if (used !== undefined)
      throw restaurantError(
        "WRONG_STATUS",
        `Bu kayıt silinemez: üzerinde ${used.name} var.`
      );
  };
  const ordered = data.db.prepare(
    `SELECT o.contact_id AS id, SUM(o.refund_of_id IS NULL) AS orders,
        SUM((SELECT COALESCE(SUM(CASE l.is_comp WHEN 1 THEN 0 ELSE l.amount - l.discount END), 0)
          FROM restaurant_order_line l WHERE l.order_id = o.id AND l.deleted_at IS NULL)) AS spent
      FROM restaurant_order o WHERE o.contact_id IN (SELECT value FROM json_each(?))
        AND o.status = 'paid' AND o.deleted_at IS NULL GROUP BY o.contact_id`
  );
  return {
    ...cards,
    // How often they came and what they left here: read once for the page.
    list: (query) => {
      const { rows, ...page } = cards.list(query);
      const came = new Map(
        (
          ordered.all(JSON.stringify(rows.map((row) => row.id))) as {
            id: string;
            orders: number;
            spent: number;
          }[]
        ).map(({ id, ...sums }) => [id, sums])
      );
      return {
        ...page,
        rows: rows.map((row) => ({
          ...row,
          ...(came.get(row.id) ?? { orders: 0, spent: 0 }),
        })),
      };
    },
    save: ({ values, ...row }, previous) => {
      const address = textOf(values["delivery_address"]);
      const write = () =>
        cards.save(
          {
            ...row,
            values: omit(
              values,
              "delivery_address",
              "delivery_neighborhood",
              "delivery_note"
            ),
          },
          previous
        );
      const saved = row.id === null ? write() : follow.through([row.id], write);
      if (address !== "" && program.isModuleOn("delivery"))
        deliverTo(saved as ContactId, address, values);
      return saved;
    },
    remove: (row, previous) => {
      refuseUsed(row.id);
      cards.remove(row, previous);
    },
    undoInsert: (row, previous) => {
      // The debt it was imported with goes back with it; the package refuses any other.
      refuseUsed(
        row.id,
        PAPERS.filter(({ name }) => name !== DEBT)
      );
      return cards.undoInsert(row, previous);
    },
  };
};

const ADDRESSES = PARTY_MODULE.tables.find(
  ({ name }) => name === "party_contact_address"
) as TableDefinition;

const addressService = ({
  data,
  services: { party },
}: RestaurantWorld): RecordService => ({
  ...tableView(data, {
    table: ADDRESSES,
    joins: "JOIN party_contact c ON c.id = t.contact_id",
    select: `t.contact_id AS contact, c.name AS contact_name, t.label AS label,
      NULLIF(t.neighborhood, '') AS neighborhood, t.address AS address,
      NULLIF(t.district, '') AS district, NULLIF(t.city, '') AS city,
      NULLIF(t.access_note, '') AS access_note`,
    name: "t.label",
    sorts: { label: "t.label" },
    filters: { contact: (value) => inClause("t.contact_id", value) },
  }),
  save: ({ id: address, values, version }, previous) => {
    const value = fieldOf(values, previous);
    return party.addresses.save({
      ...(address === null
        ? {}
        : { id: address as AddressId, version: version as number }),
      contactId: value("contact") as ContactId,
      label: textOf(value("label")),
      neighborhood: textOf(value("neighborhood")),
      address: textOf(value("address")),
      district: textOf(value("district")),
      city: textOf(value("city")),
      accessNote: textOf(value("access_note")),
      isDelivery: true,
    }).id;
  },
  remove: ({ id: address, version }) => {
    party.addresses.remove(address as AddressId, version);
  },
});

/** A definition's refusals under the editor's own field names. */
const saidOf = <T>(work: () => T): T => {
  try {
    return work();
  } catch (error) {
    if (!isCustomFieldError(error)) throw error;
    const problems = customFieldProblemsOf(error);
    throw new EngineError(problems[0]?.message as string, error.code, {
      fields: problems.map(({ message, path }) => ({ field: path, message })),
    });
  }
};
const versioned = z.object({ id, version: z.number().int().min(1) });

/** A debt written by hand, as the user writes it. */
const charged = {
  amount: kurus,
  date: day,
  description: z.string().trim().max(200).default(""),
};

/** `party`: the customers and the suppliers, their accounts, and two cards made one. */
const partyModule = (
  world: RestaurantWorld,
  accounts: Accounts
): OperationTable => {
  const { bridge, clock, data, operations, payments, services } = world;
  const { contacts: cards, ledger } = services.party;
  const { cards: follow } = services;
  const fields = services.contactFields;
  const contacts = contactService(world);
  const charges = createCharges(world);
  const need = (contact: string) => {
    const row = contacts.get(contact);
    if (row === null) throw restaurantError("NOT_FOUND", "Müşteri bulunamadı.");
    return row;
  };
  return {
    ...bridge(CONTACT, contacts),
    ...bridge(ADDRESS, addressService(world)),
    ...operationTable(operations, "party", {
      "party.account.state": operation({
        input: z.object({ contact: id }),
        run: ({ contact }) => {
          const account = payments.accountOf(contact);
          return {
            ...accounts.state(account),
            debts: accounts.debts(account).map((debt) => ({
              movement: debt.movement.id,
              label: debt.label,
              date: debt.movement.countsFrom ?? debt.movement.date,
              open: debt.movement.openAmount,
              dueOn: debt.dueOn,
              isOverdue: debt.overdue,
            })),
          };
        },
      }),
      "party.account.statement": operation({
        input: z.object({
          contact: id,
          from: day.optional(),
          to: day.optional(),
        }),
        run: ({ contact, ...range }) =>
          accounts.statement(payments.accountOf(contact), range),
      }),
      "party.account.due": operation({
        input: z.object({ movement: id, dueOn: day.nullable() }),
        undo: "Ödeme tarihi",
        run: ({ dueOn, movement }) => {
          if (dueOn !== null && dueOn < clock.today())
            throw restaurantError(
              "INVALID",
              "Ödeme tarihi bugünden önce olamaz.",
              "dueOn"
            );
          ledger.setDue({ movementId: movement as MovementId, dueOn });
          return {};
        },
      }),
      "party.charge": operation({
        input: z.object({ contact: id, ...charged }),
        write: true,
        run: ({ contact, ...charge }) => ({
          id: charges.write(payments.accountOf(need(contact).id), charge),
        }),
      }),
      "party.charge.get": operation({
        input: z.object({ charge: id }),
        run: ({ charge }) => charges.get(charge),
      }),
      "party.charge.change": operation({
        input: z.object({ charge: id, ...charged, accept }),
        write: true,
        run: ({ charge, accept: yes, ...right }) =>
          charges.change(charge, right, yes),
      }),
      "party.charge.reverse": operation({
        input: z.object({ charge: id, accept }),
        write: true,
        run: ({ charge, accept: yes }) =>
          charges.change(charge, { amount: 0 }, yes),
      }),
      "party.debtors": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          overdue: z.boolean().default(false),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: ({ limit, offset, overdue, search }) => {
          const found = ledger.debtors({
            today: clock.today(),
            search,
            overdueOnly: overdue,
            offset,
            limit,
          });
          return {
            total: found.total,
            rows: found.rows.map((row) => ({
              ...row,
              id: row.contactId,
              phone: (cards.get(row.contactId) as Contact).phoneE164 || null,
            })),
          };
        },
      }),
      // What the people of that list owe together.
      "party.debtors.total": operation({
        input: nothing,
        run: () => ledger.receivables({ today: clock.today() }),
      }),
      // What a customer ordered, the newest first.
      "party.orders": operation({
        input: z.object({
          contact: id,
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: (asked) => world.orderList(asked),
      }),
      "party.duplicates.find": operation({
        input: z.object({
          name: z.string().optional(),
          phone: z.string().optional(),
          taxNumber: z.string().optional(),
          exclude: id.optional(),
        }),
        run: ({ exclude, name, phone, taxNumber }) =>
          cards
            .suggestDuplicates({
              order: "priority",
              ...(name === undefined ? {} : { name }),
              ...(phone === undefined ? {} : { phone }),
              ...(taxNumber === undefined ? {} : { taxNumber }),
              ...(exclude === undefined
                ? {}
                : { excludeId: exclude as ContactId }),
            })
            .flatMap(({ contact, reasons }) => {
              const row = contacts.get(contact.id);
              return row === null ? [] : [{ ...row, reasons }];
            }),
      }),
      // What goes where is said before it is done.
      "party.duplicates.preview": operation({
        input: z.object({ keep: id, merge: id }),
        run: ({ keep, merge }): MergePreview => {
          const { balance: kept } = need(keep) as unknown as Owing;
          const { balance, name, version } = need(merge) as unknown as Owing;
          return {
            name,
            version,
            moves: MOVED.flatMap(({ label, sql }) => {
              const { count } = data.db.prepare(sql).get(merge) as {
                count: number;
              };
              return count === 0 ? [] : [{ label, count }];
            }),
            balance,
            after: kept + balance,
          };
        },
      }),
      "party.duplicates.merge": operation({
        input: z.object({
          keep: id,
          merge: id,
          version: z.number().int().min(1),
        }),
        write: true,
        run: ({ keep, merge, version }) => {
          if (keep === merge)
            throw restaurantError("INVALID", "İki ayrı kayıt seçin.", "merge");
          need(keep);
          need(merge);
          follow.through([merge, keep], () =>
            cards.merge({
              keepId: keep as ContactId,
              mergeId: merge as ContactId,
              mergeVersion: version,
            })
          );
          return need(keep);
        },
      }),
      /** The last card merged into this one, while it can be named: what may come back. */
      "party.duplicates.merged": operation({
        input: z.object({ contact: id }),
        run: ({ contact }) => cards.lastMerged(contact as ContactId),
      }),
      /** Makes them two again; refused once something was written for the one that stayed. */
      "party.duplicates.unmerge": operation({
        input: z.object({ merge: id }),
        write: true,
        run: ({ merge }) => {
          // Never merged: domain-party says so.
          const kept = keptBy(data, merge);
          follow.through(kept === null ? [] : [merge, kept], () =>
            cards.unmerge({ mergeId: merge as ContactId })
          );
          return need(merge);
        },
      }),
      "party.fields.list": operation({
        input: z.object({ includeArchived: z.boolean().default(false) }),
        run: ({ includeArchived }) => ({
          fields: fields.list(includeArchived),
        }),
      }),
      "party.fields.save": operation({
        input: z.object({
          known: versioned.nullable().default(null),
          // The definition itself is checked by domain-custom-field.
          field: z.record(z.string(), z.unknown()),
        }),
        write: true,
        run: ({ field, known }) => saidOf(() => fields.save(field, known)),
      }),
      "party.fields.reorder": operation({
        input: z.object({ ids: z.array(id) }),
        write: true,
        run: ({ ids }) => {
          fields.reorder(ids);
          return {};
        },
      }),
      "party.fields.archive": operation({
        input: versioned,
        write: true,
        run: ({ id: field, version }) => {
          fields.archive(field, version);
          return {};
        },
      }),
      "party.fields.restore": operation({
        input: versioned,
        write: true,
        run: ({ id: field, version }) =>
          saidOf(() => {
            fields.restore(field, version);
            return {};
          }),
      }),
      "party.fields.of": operation({
        input: z.object({ contact: id }),
        run: ({ contact }) => ({
          fields: fields.list(),
          values: fields.of(contact),
        }),
      }),
      "party.fields.write": operation({
        input: z.object({
          contact: id,
          values: z.record(z.string(), z.unknown()),
        }),
        undo: "Ek bilgiler",
        run: ({ contact, values }) => {
          need(contact);
          const { errors } = fields.write(contact, values);
          if (errors !== null)
            throw new EngineError(
              Object.values(errors)[0] as string,
              "INVALID",
              {
                fields: Object.entries(errors).map(([field, message]) => ({
                  field,
                  message,
                })),
              }
            );
          return { values: fields.of(contact) };
        },
      }),
    }),
  };
};

export { partyModule };
