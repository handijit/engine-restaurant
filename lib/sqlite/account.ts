import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  AccountId,
  AccountSummary,
  CustomerStatement,
  OpenDebt,
} from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";

import { ORDER_SOURCE } from "./payments";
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
  program,
  services: {
    documents,
    party: { ledger },
  },
}: Pick<RestaurantWorld, "clock" | "program" | "services">): Accounts => {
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
            : debt.movement.description,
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
              }),
            ],
          ]),
          // An invoice made from an order posts no debt, and still has its line.
          documents: (accountId, asked) =>
            documents
              .list({
                types: [...SALES_INVOICE_TYPES],
                accountIds: [accountId],
                ...(asked.from === undefined ? {} : { from: asked.from }),
                ...(asked.to === undefined ? {} : { to: asked.to }),
                limit: Number.MAX_SAFE_INTEGER,
              })
              .rows.filter(
                ({ cancelledAt, finalizedAt }) =>
                  finalizedAt !== null && cancelledAt === null
              )
              .map((invoice) => ({
                id: invoice.id,
                date: invoice.date,
                postedAt: invoice.finalizedAt as string,
                document: "invoice",
                documentId: invoice.id,
                number: invoice.number as string,
                label: `Fatura ${invoice.number as string}`,
              })),
        },
        account as AccountId,
        range
      );
    },
  };
};

export type { Accounts };
export { createAccounts };
