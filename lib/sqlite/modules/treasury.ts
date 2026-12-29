import type { Kurus } from "@handijitcom/decimal";
import { TREASURY_TEXTS } from "@handijitcom/domain-treasury";
import type { MovementListRow } from "@handijitcom/domain-treasury";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  CASH_ENTRIES,
  OUTPUT,
  restaurantError,
  TENDER,
} from "@handijitcom/engine-restaurant";
import type {
  CashEntryKind,
  CashMovement,
  CashState,
  ClaimAccount,
  TenderChoice,
} from "@handijitcom/engine-restaurant";
import { z } from "zod";

import {
  accept,
  chosen,
  day,
  id,
  kurus,
  money,
  nothing,
  written,
} from "../input";
import { freeKey } from "../names";
import { RESTAURANT_TABLE } from "../schema";
import { TILL_KINDS } from "../services";
import { TENDER_OWNER } from "../till";
import type { RestaurantWorld } from "../world";

/** The name of every kind of movement: the package's own, and what a till does here. */
const KIND_LABELS: Readonly<Record<string, string>> = {
  ...TREASURY_TEXTS.movementKinds,
  ...Object.fromEntries(TILL_KINDS.map(({ id: kind, label }) => [kind, label])),
};

const movementView = (row: MovementListRow): CashMovement => ({
  id: row.id,
  number: row.number,
  kindLabel:
    row.reversalOf === null
      ? (KIND_LABELS[row.kind] as string)
      : `${KIND_LABELS[row.kind] as string} geri alındı`,
  amount: row.amount,
  date: row.date,
  at: row.createdAt,
  accountName: row.accountName,
  detail: [
    row.partyName,
    row.documentRef,
    // Of what was taken back the user's words are why, not what it was.
    row.reversalOf === null || row.description?.includes("geri alındı")
      ? row.description
      : ["Neden:", row.description].join(" "),
  ]
    .filter(Boolean)
    .join(" · "),
  // An order's money goes back with the order, what was collected with its receipt.
  canReverse:
    row.sourceType === null && row.partyAccountId === null && row.undo !== null,
  isCollection: row.partyAccountId !== null && row.undo !== null,
  isTakenBack: row.reversedBy !== null || row.takenBackBy !== null,
});

const tenderRecord = ({ data }: RestaurantWorld): RecordService =>
  tableRecord(data, {
    table: RESTAURANT_TABLE.tender,
    select:
      "t.name AS name, t.kind AS kind, t.commission AS commission, t.opens_drawer AS opens_drawer",
    booleans: ["opens_drawer"],
    name: "t.name_key",
    sorts: { name: "t.sort", kind: "t.kind" },
    filters: { kind: "t.kind" },
    keys: { name: "name_key" },
    write: ({ previous, value }) => {
      const name = value("name") as string;
      const kind = value("kind") as string;
      if (previous !== null && previous["kind"] !== kind)
        throw restaurantError(
          "INVALID",
          "Tür sonradan değişmez; yeni bir ödeme türü ekleyin.",
          "kind"
        );
      return {
        name,
        name_key: freeKey(data, "restaurant_tender", name, previous?.id),
        kind,
        commission: value("commission"),
        opens_drawer: value("opens_drawer"),
        ...(previous === null
          ? {
              sort: (
                data.db
                  .prepare(
                    "SELECT COALESCE(MAX(sort), -1) + 1 AS next FROM restaurant_tender"
                  )
                  .get() as { next: number }
              ).next,
            }
          : {}),
      };
    },
    canRemove: ({ id: tender }) => {
      const { others } = data.db
        .prepare(
          `SELECT COUNT(*) AS others FROM restaurant_tender
            WHERE kind = 'cash' AND id <> ? AND deleted_at IS NULL`
        )
        .get(tender) as { others: number };
      if (others === 0)
        throw restaurantError(
          "CONFLICT",
          "Nakit ödeme türü silinmez; kasa onunla çalışır."
        );
    },
  });

/** `treasury`: the ways to pay, the till and what is written on it by hand. */
const treasuryModule = (world: RestaurantWorld): OperationTable => {
  const {
    audit,
    bridge,
    data,
    dayEnd,
    days,
    operations,
    outputs,
    payments,
    services: { answered, party, treasury },
    till,
    tips,
  } = world;
  const { db } = data;
  return {
    ...bridge(TENDER, tenderRecord(world)),
    ...operationTable(operations, "treasury", {
      "treasury.tenders": operation({
        input: nothing,
        run: () =>
          (
            db
              .prepare(
                `SELECT id, name, kind, opens_drawer AS opensDrawer FROM restaurant_tender
                  WHERE deleted_at IS NULL ORDER BY sort, name_key`
              )
              .all() as (Omit<TenderChoice, "opensDrawer"> & {
              opensDrawer: number;
            })[]
          ).map((row): TenderChoice => ({
            ...row,
            opensDrawer: row.opensDrawer === 1,
          })),
      }),
      "treasury.state": operation({
        input: nothing,
        run: (): CashState => {
          const { date, open } = days.state();
          const cash = treasury.defaultAccount({ method: "cash" });
          return {
            date,
            openedAt: open?.openedAt ?? null,
            cash: cash?.balance ?? 0,
            tips: tips.waiting(),
            byTender: db
              .prepare(
                `SELECT t.name AS name, SUM(y.amount) AS amount FROM restaurant_payment y
                  JOIN restaurant_tender t ON t.id = y.tender_id WHERE y.business_day_id IN
                    (SELECT id FROM restaurant_business_day WHERE business_date = ? AND deleted_at IS NULL)
                  GROUP BY t.id HAVING SUM(y.amount) <> 0 ORDER BY t.sort, t.id`
              )
              .all(date) as { name: string; amount: number }[],
          };
        },
      }),
      "treasury.movements": operation({
        input: z.object({
          from: day.optional(),
          to: day.optional(),
          search: z.string().max(200).optional(),
          /** Only what was taken from, or paid to, one person. */
          contact: id.optional(),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: ({ contact, from, limit, offset, search, to }) => {
          const page = treasury.movements({
            ...(contact === undefined
              ? {}
              : { partyAccountId: payments.accountOf(contact) as never }),
            ...(from === undefined ? {} : { from }),
            ...(to === undefined ? {} : { to }),
            ...(search === undefined ? {} : { search }),
            offset,
            limit,
          });
          return { total: page.total, rows: page.rows.map(movementView) };
        },
      }),
      "treasury.entry": operation({
        input: z.object({
          kind: z.enum(
            CASH_ENTRIES.map(({ value }) => value) as [CashEntryKind]
          ),
          tender: id,
          amount: kurus,
          description: z.string().trim().max(300).default(""),
          contact: id.nullable().default(null),
          accept,
        }),
        write: true,
        run: ({
          accept: yes,
          amount,
          contact,
          description,
          kind,
          tender: tenderId,
        }) => {
          const tender = till.tender(tenderId);
          const isHandOver = kind === "cash_in" || kind === "cash_out";
          if (
            tender.kind !== "cash" &&
            (isHandOver || tender.kind !== "transfer")
          )
            throw restaurantError(
              "INVALID",
              "Bu hareket bu ödeme türüyle yazılmaz.",
              "tender"
            );
          const { date } = days.need();
          const account = till.accountOf(tender);
          const method = tender.kind === "cash" ? "cash" : "wire_transfer";
          if (kind === "supplier") {
            if (contact === null)
              throw restaurantError("INVALID", "Tedarikçiyi seçin.", "contact");
            const { cash } = answered(yes, () =>
              party.ledger.pay({
                accountId: payments.accountOf(contact),
                date,
                amount: amount as Kurus,
                cashAccountId: account.id,
                method,
                allocate: "oldest",
                ...(description === "" ? {} : { description }),
              })
            );
            outputs.render({ output: OUTPUT.receipt, record: cash.sourceId });
            return { id: cash.sourceId, isReceipt: true };
          }
          if (description === "")
            throw restaurantError(
              "INVALID",
              "Ne için olduğunu yazın.",
              "description"
            );
          return {
            id: answered(yes, () =>
              treasury.recordMovement({
                kind,
                accountId: account.id,
                amount: amount as Kurus,
                date,
                method,
                description,
              })
            ).id,
            isReceipt: false,
          };
        },
      }),
      "treasury.movement.reverse": operation({
        input: z.object({ movement: id, reason: written }),
        write: true,
        run: ({ movement, reason }) => {
          const row = treasury.getMovement(movement as never);
          if (row.sourceType !== null || row.partyAccountId !== null)
            throw restaurantError(
              "WRONG_STATUS",
              "Bu hareket kendi hesabından ya da makbuzundan geri alınır."
            );
          treasury.takeBack(row.id, { date: days.need().date, reason });
          return {};
        },
      }),
      // What the cards' companies still owe, one account a way to pay.
      "treasury.claims": operation({
        input: nothing,
        run: (): readonly ClaimAccount[] =>
          treasury
            .listAccounts({ kind: "pos" })
            .filter(({ ownerType }) => ownerType === TENDER_OWNER)
            .map(({ balance, id: account, name }) => ({
              account,
              name,
              balance,
              rows: treasury.posPending(account).map((row) => ({
                id: row.movementId,
                date: row.date,
                amount: row.amount,
                commission: row.expectedCommission,
                description: row.description ?? "",
              })),
            }))
            .filter(({ balance, rows }) => balance !== 0 || rows.length > 0),
      }),
      "treasury.claims.settle": operation({
        input: z.object({
          account: id,
          movements: z.array(id).min(1, "Yatan ödemeleri seçin.").max(5_000),
          commission: money,
          date: day,
        }),
        write: true,
        run: ({ account, commission, date, movements }) => {
          const { net } = treasury.settlePos({
            posAccountId: account as never,
            movementIds: movements as never,
            bankAccountId: treasury.accountFor({ method: "wire_transfer" }).id,
            commission: commission as Kurus,
            date,
          });
          return { net };
        },
      }),
      // Asking opens the till's day: a day of cards alone is counted too.
      "treasury.session.read": operation({
        input: nothing,
        write: true,
        run: dayEnd.read,
      }),
      "treasury.session.close": operation({
        input: z.object({
          counts: z
            .array(
              z.object({
                sessionId: id,
                counted: money,
                comparisons: z
                  .array(z.object({ label: z.string(), reported: money }))
                  .default([]),
                note: z.string().trim().max(300).nullable().default(null),
                accept,
              })
            )
            .min(1),
        }),
        write: true,
        run: ({ counts }) => ({ id: dayEnd.close(counts) }),
      }),
      "treasury.session.reopen": operation({
        input: z.object({ day: id }),
        write: true,
        run: ({ day: closed }) => {
          dayEnd.reopen(closed);
          return {};
        },
      }),
      "treasury.session.list": operation({
        input: z.object({
          search: z.string().trim().max(20).default(""),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: dayEnd.list,
      }),
      "treasury.drawer.open": operation({
        input: chosen,
        write: true,
        run: (given) => {
          audit.write({
            action: "drawer_open",
            reason: audit.reasonOf("drawer", given),
            note: given.note,
          });
          return {};
        },
      }),
    }),
  };
};

export { treasuryModule };
