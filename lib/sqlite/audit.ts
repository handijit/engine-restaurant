import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { CompanyClock } from "@handijitcom/engine-kit/sqlite";
import { restaurantError } from "@handijitcom/engine-restaurant";
import type {
  AuditAction,
  ReasonKind,
  StockEffect,
} from "@handijitcom/engine-restaurant";

import type { BusinessDays } from "./business-day";
import { RESTAURANT_TABLE } from "./schema";

/** Why something was done, as the user chose it. */
type GivenReason = {
  readonly reasonId: string;
  readonly note?: string | undefined;
};

/** A chosen reason, read from the list. */
type KnownReason = {
  readonly id: string;
  readonly label: string;
  readonly stockEffect: StockEffect;
};

type AuditEntry = {
  readonly action: AuditAction;
  readonly orderId?: string | null;
  readonly lineId?: string | null;
  readonly tableId?: string | null;
  /** What it changed in money; default nothing. */
  readonly amount?: number;
  readonly reason?: KnownReason | null;
  readonly note?: string | undefined;
  readonly staffId?: string | null;
};

/** What was voided, given free or made cheaper, why and by whom: rows that never change. */
type Audit = {
  /** The reason chosen, of the kind asked for; one that is missing or of another kind is refused. */
  readonly reasonOf: (kind: ReasonKind, given: GivenReason) => KnownReason;
  readonly write: (entry: AuditEntry) => void;
};

const createAudit = (
  data: DataContext,
  { clock, days }: { readonly clock: CompanyClock; readonly days: BusinessDays }
): Audit => {
  const store = createStore(data, RESTAURANT_TABLE.audit_event);
  return {
    reasonOf: (kind, { reasonId }) => {
      const reason = data.db
        .prepare(
          `SELECT id, label, stock_effect AS stockEffect FROM restaurant_reason
            WHERE id = ? AND kind = ? AND deleted_at IS NULL`
        )
        .get(reasonId, kind) as KnownReason | undefined;
      if (reason === undefined)
        throw restaurantError("INVALID", "Bir neden seçin.", "reasonId");
      return reason;
    },
    write: ({
      action,
      amount = 0,
      lineId = null,
      note = "",
      orderId = null,
      reason = null,
      staffId = null,
      tableId = null,
    }) => {
      store.insert({
        action,
        business_day_id: days.need().id,
        order_id: orderId,
        line_id: lineId,
        table_id: tableId,
        amount,
        reason_id: reason?.id ?? null,
        reason: reason?.label ?? "",
        note: note.trim(),
        staff_id: staffId,
        at: clock.now(),
      });
    },
  };
};

export type { Audit, AuditEntry, GivenReason, KnownReason };
export { createAudit };
