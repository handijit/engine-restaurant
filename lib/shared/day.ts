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
 * The date a new business day opens with: the day it is, also when that day's end was taken
 * already; what is sold after a closing is still of the day it is sold on, and has an end of its
 * own. Never before the last closed day: a clock set back writes nothing among the closed ones.
 */
const nextBusinessDate = (today: string, lastClosed: string | null): string =>
  lastClosed === null || lastClosed < today ? today : lastClosed;

export type { BusinessDayState };
export { nextBusinessDate, OPEN_DAY_WARNING_HOURS };
