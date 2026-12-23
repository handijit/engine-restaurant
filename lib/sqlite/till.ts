import type { JsonValue } from "@handijitcom/data";
import { uniqueKey } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Account } from "@handijitcom/domain-treasury";
import { restaurantError } from "@handijitcom/engine-restaurant";
import type { TenderKind } from "@handijitcom/engine-restaurant";

import type { BusinessDays } from "./business-day";
import { RESTAURANT_TABLE } from "./schema";
import type { RestaurantServices } from "./services";

type TenderRow = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly name_key: string;
  readonly kind: TenderKind;
  /** `Pct2`. */
  readonly commission: number;
  readonly opens_drawer: number;
  readonly sort: number;
};
type NewTender = {
  readonly name: string;
  readonly kind: TenderKind;
  readonly opensDrawer?: boolean;
  readonly sort: number;
};

/** Where the money of each way to pay is kept. */
type Till = {
  readonly tender: (id: string) => TenderRow;
  /** Puts in a way to pay the program comes with. */
  readonly install: (tender: NewTender) => void;
  /** The drawer, its day open. */
  readonly cash: () => Account;
  /** The account a way to pay is taken into; what is left on account has none. */
  readonly accountOf: (tender: TenderRow) => Account;
};

/** The account of what a card's company is still to pay out names its way to pay by this. */
const TENDER_OWNER = "restaurant.tender";

const createTill = (
  data: DataContext,
  {
    days,
    treasury,
  }: {
    readonly days: BusinessDays;
    readonly treasury: RestaurantServices["treasury"];
  }
): Till => {
  const tenders = createStore<TenderRow>(data, RESTAURANT_TABLE.tender);
  const cash = (): Account => {
    const { date } = days.need();
    const till =
      treasury
        .listAccounts({ kind: "cash" })
        .find(({ ownerType }) => ownerType === null) ??
      treasury.createAccount({ kind: "cash", name: "Kasa" });
    // The till's day is the business day: past midnight it is still the evening's.
    if (treasury.currentSession(till.id) === null)
      treasury.openSession({ accountId: till.id, date });
    return till;
  };
  return {
    tender: (id) => {
      const tender = tenders.get(id);
      if (tender === undefined)
        throw restaurantError("INVALID", "Ödeme türünü seçin.", "tender");
      return tender;
    },
    install: ({ kind, name, opensDrawer = false, sort }) => {
      tenders.insert({
        name,
        name_key: uniqueKey(name),
        kind,
        opens_drawer: opensDrawer,
        sort,
      } as Readonly<Record<string, JsonValue>>);
    },
    cash,
    accountOf: ({ commission, id, kind, name }) => {
      if (kind === "cash") return cash();
      if (kind === "transfer")
        return treasury.accountFor({ method: "wire_transfer" });
      // Each terminal and each card company pays out on its own.
      const commissionPpm = (commission * 100) as never;
      const own = treasury.listAccounts({
        ownerType: TENDER_OWNER,
        ownerId: id,
      })[0];
      if (own === undefined)
        return treasury.createAccount({
          kind: "pos",
          name,
          commissionPpm,
          ownerType: TENDER_OWNER,
          ownerId: id,
        });
      return own.name === name && (own.commissionPpm ?? 0) === commissionPpm
        ? own
        : treasury.updateAccount(own.id, own.version, { name, commissionPpm });
    },
  };
};

export type { NewTender, TenderRow, Till };
export { createTill };
