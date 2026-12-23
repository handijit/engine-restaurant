import { z } from "zod";

/** An operation that asks for nothing. */
const nothing = z.object({}).optional();

/** The whole minutes between two instants; a clock set back answers none. */
const minutesSince = (from: string, now: string): number =>
  Math.max(0, Math.floor((Date.parse(now) - Date.parse(from)) / 60_000));

export { minutesSince, nothing };
