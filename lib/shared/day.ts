import { addDays } from "@handijitcom/date";

/** A day left open longer than this is said on Bugün. */
const OPEN_DAY_WARNING_HOURS = 30;

/** The business day as the screens see it. */
type BusinessDayState = {
  /** The open day; null before the first sale after a closing. */
  readonly open: {
    readonly id: string;
    readonly date: string;
    readonly openedAt: string;
    /** Open longer than `OPEN_DAY_WARNING_HOURS`. */
    readonly isOverdue: boolean;
  } | null;
  /** The date the next sale is written to. */
  readonly date: string;
};

/**
 * The date a new business day opens with: today's, or the one after the last closed day when
 * today's is closed already; what is sold after the closing is the next day's.
 */
const nextBusinessDate = (today: string, lastClosed: string | null): string =>
  lastClosed === null || lastClosed < today ? today : addDays(lastClosed, 1);

export type { BusinessDayState };
export { nextBusinessDate, OPEN_DAY_WARNING_HOURS };
