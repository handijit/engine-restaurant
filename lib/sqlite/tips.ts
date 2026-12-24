import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { allocate } from "@handijitcom/decimal";
import type { Kurus } from "@handijitcom/decimal";
import type { MovementId } from "@handijitcom/domain-treasury";
import { restaurantError } from "@handijitcom/engine-restaurant";
import type { TipRule } from "@handijitcom/engine-restaurant";

import type { BusinessDays } from "./business-day";
import { RESTAURANT_TABLE } from "./schema";
import type { RestaurantServices } from "./services";
import type { Till } from "./till";

type ShareRow = {
  readonly id: string;
  readonly business_day_id: string;
  readonly staff_id: string;
  readonly rule: TipRule;
  readonly worked_min: number | null;
  readonly amount: number;
  readonly treasury_movement_id: MovementId;
  readonly reverses_id: string | null;
};

/** The tips: the staff's money in the till until it is given to them. */
type Tips = {
  /** What was left by the guests and not yet given to the staff. */
  readonly waiting: () => number;
  /** Shares an amount of it out and pays each their part from the till. */
  readonly distribute: (
    rule: TipRule,
    amount: number,
    people: readonly {
      readonly staff: string;
      readonly minutes?: number | null | undefined;
    }[]
  ) => readonly { readonly staff: string; readonly amount: number }[];
  /** Puts a share given out on the open day back. */
  readonly takeBack: (share: string, reason: string) => void;
};

const TIP_SOURCE = "restaurant.tip_share";

const createTips = (
  data: DataContext,
  {
    days,
    now,
    services: { employee, treasury },
    till,
  }: {
    readonly days: BusinessDays;
    readonly now: () => string;
    readonly services: RestaurantServices;
    readonly till: Till;
  }
): Tips => {
  const { db } = data;
  const shares = createStore<ShareRow>(data, RESTAURANT_TABLE.tip_share);
  const waiting = (): number =>
    (
      db
        .prepare(
          `SELECT (SELECT COALESCE(SUM(tip), 0) FROM restaurant_payment WHERE tip <> 0)
            - (SELECT COALESCE(SUM(amount), 0) FROM restaurant_tip_share) AS waiting`
        )
        .get() as { waiting: number }
    ).waiting;
  const nameOf = (staff: string): string => {
    const card = employee.staff.get(staff as never);
    if (card === null)
      throw restaurantError("NOT_FOUND", "Çalışan bulunamadı.", "people");
    return card.name;
  };
  return {
    waiting,
    distribute: (rule, amount, people) => {
      if (amount > waiting())
        throw restaurantError(
          "INVALID",
          "Dağıtılacak bahşişten fazlası dağıtılamaz.",
          "amount"
        );
      if (new Set(people.map(({ staff }) => staff)).size < people.length)
        throw restaurantError("INVALID", "Bir çalışan iki kez seçilmiş.");
      const weights = people.map(({ minutes, staff }) => {
        if (rule === "equal") return 1;
        if (minutes === null || minutes === undefined || minutes <= 0)
          throw restaurantError(
            "INVALID",
            `${nameOf(staff)}: çalışma süresini yazın.`,
            "people"
          );
        return minutes;
      });
      const { date, id: business_day_id } = days.need();
      const account = till.cash();
      return allocate(amount as Kurus, weights, "largestShare").flatMap(
        (share, index) => {
          const { minutes, staff } = people[index] as (typeof people)[number];
          const name = nameOf(staff);
          // Fewer kuruş than people: nothing is paid to who gets none.
          if (share === 0) return [];
          const { id: movement } = treasury.recordMovement({
            kind: "tip_return",
            accountId: account.id,
            amount: share,
            date,
            method: "cash",
            partyName: name,
            sourceType: TIP_SOURCE,
            sourceId: staff,
          });
          shares.insert({
            business_day_id,
            staff_id: staff,
            rule,
            worked_min: rule === "hours" ? (minutes as number) : null,
            amount: share,
            treasury_movement_id: movement,
            reverses_id: null,
            at: now(),
          });
          return [{ staff, amount: share }];
        }
      );
    },
    takeBack: (id, reason) => {
      const share = shares.get(id);
      if (share === undefined || share.reverses_id !== null)
        throw restaurantError("NOT_FOUND", "Bahşiş ödemesi bulunamadı.");
      if (shares.list({ where: "reverses_id = ?", params: [id] }).length > 0)
        throw restaurantError(
          "WRONG_STATUS",
          "Bu bahşiş ödemesi zaten geri alınmış."
        );
      const { date, id: today } = days.need();
      if (share.business_day_id !== today)
        throw restaurantError(
          "PERIOD_LOCKED",
          "Bu dağıtımın gününün sonu alındı; geri alınmaz."
        );
      const [movement] = treasury.takeBack(share.treasury_movement_id, {
        date,
        reason,
      });
      shares.insert({
        business_day_id: today,
        staff_id: share.staff_id,
        rule: share.rule,
        worked_min: share.worked_min,
        amount: 0 - share.amount,
        treasury_movement_id: (movement as { id: MovementId }).id,
        reverses_id: id,
        at: now(),
      });
    },
  };
};

export type { Tips };
export { createTips, TIP_SOURCE };
