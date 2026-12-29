import { instantToZonedTime } from "@handijitcom/date";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  AccountId,
  AccountSummary,
  CustomerStatement,
  OpenDebt,
} from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";

import { CHARGE_SOURCE } from "./charges";
import { ORDER_SOURCE } from "./payments";
import { createWork } from "./work";
import type { RestaurantWorld } from "./world";

type Days = {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
};

/** The customers' accounts (ORTAK section 17) as the screens and the papers read them. */
type Accounts = {
  readonly state: (
    account: string
  ) => AccountSummary & { readonly overdue: number };
  /** What is owed, the oldest first, each named by its paper. */
  readonly debts: (
    account: string
  ) => readonly (OpenDebt & { readonly label: string })[];
  /** Every movement and invoice named by its paper, with what is owed after each. */
  readonly statement: (account: string, range?: Days) => CustomerStatement;
};

const createAccounts = ({
  clock,
  data,
  program,
  services: {
    documents,
    party: { ledger },
  },
}: Pick<
  RestaurantWorld,
  "clock" | "data" | "program" | "services"
>): Accounts => {
  const ordered = data.db.prepare(
    "SELECT DISTINCT source_id AS id FROM party_movement WHERE source_type = ? AND account_id = ?"
  );
  const orderLabel = (number: string): string =>
    `${program.term("order")} ${number}`;
  const debts: Accounts["debts"] = (account) =>
    ledger
      .openDebts({ accountId: account as AccountId, today: clock.today() })
      .map((debt) => ({
        ...debt,
        label:
          debt.movement.sourceType === ORDER_SOURCE
            ? orderLabel(debt.movement.reference)
            : debt.movement.description || "Borç",
      }));
  return {
    debts,
    state: (account) => ({
      ...ledger.accountSummary(account as AccountId, { today: clock.today() }),
      overdue: debts(account)
        .filter(({ overdue }) => overdue)
        .reduce((sum, { movement }) => sum + movement.openAmount, 0),
    }),
    statement: (account, { from, to } = {}) => {
      const work = createWork(
        data,
        "order"
      )(
        (ordered.all(ORDER_SOURCE, account) as { id: string }[]).map(
          ({ id }) => id
        )
      );
      const range = {
        ...(from === undefined ? {} : { from }),
        ...(to === undefined ? {} : { to }),
      };
      return customerStatement(
        {
          ledger,
          sources: new Map([
            [
              ORDER_SOURCE,
              (documentId, row) => ({
                document: "order",
                documentId,
                number: row.documentLabel,
                label: orderLabel(row.documentLabel),
                type: program.term("order"),
                description: work(documentId),
              }),
            ],
            [
              CHARGE_SOURCE,
              (documentId, { description }) => ({
                // Its first line and what put it right later open it; one deleted has nothing to open.
                document:
                  ledger.sourceDebts({
                    sourceType: CHARGE_SOURCE,
                    sourceId: documentId,
                  }).length === 0
                    ? "movement"
                    : "charge",
                documentId,
                number: "",
                label: "Borç",
                type: "Borç",
                description,
              }),
            ],
          ]),
          // An invoice made from an order posts no debt, and still has its line. One cancelled on a
          // later day keeps it, and has another on that day; on its own day it never was. An older
          // one may have been cancelled in the days asked for, so they are not cut from the start.
          documents: (accountId, asked) =>
            documents
              .list({
                types: [...SALES_INVOICE_TYPES],
                accountIds: [accountId],
                ...(asked.to === undefined ? {} : { to: asked.to }),
                limit: Number.MAX_SAFE_INTEGER,
              })
              .rows.flatMap((invoice) => {
                const { cancelledAt, date, finalizedAt, id } = invoice;
                if (finalizedAt === null) return [];
                const number = invoice.number as string;
                const cut = {
                  id: id as string,
                  date,
                  postedAt: finalizedAt,
                  document: "invoice",
                  documentId: id,
                  number,
                  label: `Fatura ${number}`,
                  type: "Fatura",
                  description: "",
                };
                if (cancelledAt === null) return [cut];
                const cancelledOn = instantToZonedTime(
                  new Date(cancelledAt)
                ).date;
                return cancelledOn <= date
                  ? []
                  : [
                      cut,
                      {
                        ...cut,
                        id: `${id}:cancelled`,
                        date: cancelledOn,
                        postedAt: cancelledAt,
                        label: `Fatura ${number} iptal edildi`,
                        description: "İptal edildi",
                      },
                    ];
              }),
        },
        account as AccountId,
        range
      );
    },
  };
};

export type { Accounts };
export { createAccounts };
