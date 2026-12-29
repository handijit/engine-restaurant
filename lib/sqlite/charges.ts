import { formatMoney } from "@handijitcom/app-kit";
import { newId } from "@handijitcom/data";
import type { Kurus } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import { restaurantError } from "@handijitcom/engine-restaurant";

import type { RestaurantWorld } from "./world";

/** What a debt written by hand is written under in the ledger. */
const CHARGE_SOURCE = "restaurant.charge";
/** The answer that lets a debt fall below what was collected of it. */
const COLLECTED = "collected";

/** What is written of a debt: how much, of which day, what for. */
type Charge = {
  readonly amount: number;
  readonly date: string;
  readonly description: string;
};
type Charges = {
  /** The debt as it stands; null: it was taken back. */
  readonly get: (id: string) => Charge | null;
  /** Writes a debt on a customer's account; answers the id it is changed by. */
  readonly write: (account: string, charge: Charge) => string;
  /**
   * Puts a written debt right; an amount of 0 takes it back. Answers what it was, which "Geri al"
   * writes again: a movement of the ledger is put right by another, never unwritten.
   */
  readonly change: (
    id: string,
    charge: Partial<Charge> & Pick<Charge, "amount">,
    yes: readonly string[]
  ) => Charge;
};

/**
 * The debts written by hand on a customer's account ("Borç yaz"): the ledger's alone, no order and
 * no money. A change is written today, so what was owed on the days before stays as it was.
 */
const createCharges = ({
  clock,
  services: {
    party: { ledger },
  },
}: Pick<RestaurantWorld, "clock" | "services">): Charges => {
  const sourceType = CHARGE_SOURCE;
  return {
    get: (sourceId) => {
      const [debt] = ledger.sourceDebts({ sourceType, sourceId });
      if (debt === undefined) return null;
      const { amount, countsFrom, date, description } = debt.movement;
      return { amount, date: countsFrom ?? date, description };
    },
    write: (account, { amount, ...charge }) => {
      const sourceId = newId();
      ledger.setSourceDebt({
        accountId: account as AccountId,
        sourceType,
        sourceId,
        amount: amount as Kurus,
        ...charge,
      });
      // Money they had with us closes it now.
      ledger.settle(account as AccountId);
      return sourceId;
    },
    change: (sourceId, { amount, ...charge }, yes) => {
      const [debt] = ledger.sourceDebts({ sourceType, sourceId });
      if (debt === undefined)
        throw restaurantError(
          "NOT_FOUND",
          "Borç bulunamadı; silinmiş olabilir."
        );
      const { accountId, description, ...was } = debt.movement;
      // One changed since counts from its own day, not from the day of the change.
      const date = was.countsFrom ?? was.date;
      const collected = was.amount - was.openAmount;
      if (amount < collected && !yes.includes(COLLECTED))
        throw restaurantError(
          "INVALID",
          `Bu borcun ${formatMoney(collected as Kurus)} kadarı tahsil edilmiş; ${formatMoney((collected - amount) as Kurus)} müşterinin alacağı olur. ${amount === 0 ? "Yine de silinsin mi?" : "Yine de değişsin mi?"}`,
          "amount",
          { accept: COLLECTED, collected, over: collected - amount }
        );
      ledger.setSourceDebt({
        accountId,
        sourceType,
        sourceId,
        amount: amount as Kurus,
        date,
        description,
        ...charge,
        reversedOn: clock.today(),
      });
      ledger.settle(accountId);
      return { amount: was.amount, date, description };
    },
  };
};

export { CHARGE_SOURCE, createCharges };
