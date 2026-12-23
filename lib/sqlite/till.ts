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
  /** The drawer, its day open: the first one the place had. */
  readonly cash: () => Account;
  /** Every drawer of the place, that one first, their days open. */
  readonly drawers: () => readonly Account[];
  /** The cash a courier has with them. */
  readonly courier: (staff: string) => Account;
  /** The account a way to pay is taken into; what is left on account has none. */
  readonly accountOf: (tender: TenderRow) => Account;
};

/** The account of what a card's company is still to pay out names its way to pay by this. */
const TENDER_OWNER = "restaurant.tender";

/** A courier's account names them by this. */
const COURIER_OWNER = "restaurant.courier";

const LIRA = "TRY";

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
  /** Cash has a day, and it is the business day: past midnight it is still the evening's. */
  const opened = (account: Account, date: string): Account => {
    if (treasury.currentSession(account.id) === null)
      treasury.openSession({ accountId: account.id, date });
    return account;
  };
  const drawers = (): readonly Account[] => {
    const { date } = days.need();
    // By age, not by name: a drawer added later never takes the first one's money.
    const own = treasury
      .listAccounts({ kind: "cash" })
      .filter(
        ({ currency, ownerType }) => ownerType === null && currency === LIRA
      )
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    return (
      own.length === 0
        ? [treasury.createAccount({ kind: "cash", name: "Kasa" })]
        : own
    ).map((account) => opened(account, date));
  };
  const cash = (): Account => drawers()[0] as Account;
  const courier = (staff: string): Account => {
    const { date } = days.need();
    return opened(
      treasury.listAccounts({
        ownerType: COURIER_OWNER,
        ownerId: staff,
      })[0] ??
        treasury.createAccount({
          kind: "cash",
          name: "Kurye",
          ownerType: COURIER_OWNER,
          ownerId: staff,
        }),
      date
    );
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
    drawers,
    courier,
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
      return own.name === name && own.commissionPpm === commissionPpm
        ? own
        : treasury.updateAccount(own.id, own.version, { name, commissionPpm });
    },
  };
};

export type { NewTender, TenderRow, Till };
export { COURIER_OWNER, createTill, TENDER_OWNER };
