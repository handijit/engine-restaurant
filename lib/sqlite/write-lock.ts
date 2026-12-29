import type { Row } from "@handijitcom/data";
import type { Database } from "@handijitcom/data/node";
import type { WriteEvent } from "@handijitcom/data/sqlite";
import { restaurantError } from "@handijitcom/engine-restaurant";

/** Why a stored row may not change any more, or null: by its table's name. */
type RowLocks = Readonly<Record<string, (row: Row) => string | null>>;

const CLOSED = "Bu günün sonu alındı; kapanmış gün değişmez.";

/**
 * Runs before every write of the open file, the undo's and the import's among them: a locked row
 * is not changed, removed or brought back, whoever writes. The engine's own are a closed day and
 * what was written on it.
 */
const createWriteLock = (
  db: Pick<Database, "prepare">,
  locks: RowLocks
): ((event: WriteEvent) => void) => {
  const isClosed = db.prepare(
    "SELECT 1 FROM restaurant_business_day WHERE id = ? AND status = 'closed'"
  );
  return ({ previous, row, table }) => {
    if (previous === null) return;
    // The end of the last day taken back (`DayEnd.reopen`): no other write opens a closed day.
    if (table.name === "restaurant_business_day" && row["status"] === "open")
      return;
    const day =
      table.name === "restaurant_business_day"
        ? previous["id"]
        : previous["business_day_id"];
    if (typeof day === "string" && isClosed.get(day) !== undefined)
      throw restaurantError("PERIOD_LOCKED", CLOSED);
    const why = locks[table.name]?.(previous) ?? null;
    if (why !== null) throw restaurantError("PERIOD_LOCKED", why);
  };
};

export type { RowLocks };
export { createWriteLock };
