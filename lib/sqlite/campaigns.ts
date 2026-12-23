import type { SqlValue } from "@handijitcom/data/sqlite";
import type { PromotionService } from "@handijitcom/domain-promotion";

import { wallNow } from "./input";

/** What a rule names a dish or a menu by. */
const ITEM = "product.product";
/** The marks of a line a rule leaves out: the law's, and a price that is of one portion. */
const FLAG = Object.freeze({ alcohol: "alcohol", portions: "portions" });
/** Why a rule does not hold at a moment, whatever is ordered. */
const NOT_NOW: ReadonlySet<string> = new Set([
  "notStarted",
  "ended",
  "wrongDay",
  "wrongTime",
]);

/** A line as the campaigns look at it. */
type Priced = {
  readonly id: string;
  readonly product: string;
  readonly groupId: string;
  readonly flags: readonly string[];
  readonly orderedAt: string;
  readonly qty: number;
  /** What the dish itself comes to, its options left out. */
  readonly amount: number;
};
/** What a campaign takes off a line. */
type Off = {
  readonly id: string;
  readonly name: string;
  readonly amount: number;
};

type Campaigns = {
  /** What is taken off each line; a line no campaign touches is not there. */
  readonly of: (lines: readonly Priced[]) => ReadonlyMap<string, Off>;
  /** Whether the same campaigns run at both moments. */
  readonly isSame: (one: string, other: string) => boolean;
};

/**
 * What the campaigns take off an order. A dish keeps the campaigns of the moment it was ordered
 * at, whenever the bill is asked for; a line has at most one, the one that takes the most off.
 */
const createCampaigns = (
  promotions: PromotionService,
  db: { prepare: (sql: string) => { get: (...params: SqlValue[]) => unknown } }
): Campaigns => {
  const evaluate = (lines: readonly Priced[], at: string) =>
    promotions.evaluate({
      basket: {
        at: wallNow(at),
        lines: lines.map(({ amount, flags, groupId, id, product, qty }) => ({
          key: id,
          item: { type: ITEM, id: product },
          groupId,
          flags,
          qty,
          amount,
        })),
      },
    });
  const has = db.prepare(
    "SELECT 1 FROM promotion_rule WHERE is_active = 1 AND deleted_at IS NULL LIMIT 1"
  );
  const isAny = (): boolean => has.get() !== undefined;
  /** The campaigns that run at a moment, as one word. */
  const runningAt = (at: string): string =>
    evaluate([], at)
      .candidates.filter(({ reasons }) =>
        reasons.every(({ code }) => !NOT_NOW.has(code))
      )
      .map(({ ruleId }) => ruleId)
      .sort()
      .join();
  return {
    isSame: (one, other) => !isAny() || runningAt(one) === runningAt(other),
    of: (lines) => {
      const off = new Map<string, Off>();
      if (lines.length === 0 || !isAny()) return off;
      const moments = new Map(
        [...new Set(lines.map(({ orderedAt }) => orderedAt))].map((at) => [
          at,
          runningAt(at),
        ])
      );
      // What was ordered under the same campaigns counts together, two for one included.
      for (const running of new Set(moments.values())) {
        const together = lines.filter(
          ({ orderedAt }) => moments.get(orderedAt) === running
        );
        const [{ orderedAt }] = together as [Priced];
        for (const { lines: given, name, ruleId } of evaluate(
          together,
          orderedAt
        ).applied)
          for (const { amount, key } of given)
            if (amount > 0) off.set(key, { id: ruleId, name, amount });
      }
      return off;
    },
  };
};

export type { Campaigns, Off, Priced };
export { createCampaigns, FLAG, ITEM };
