import { z } from "zod";

/** An operation that asks for nothing. */
const nothing = z.object({}).optional();

/** The whole minutes between two instants; a clock set back answers none. */
const minutesSince = (from: string, now: string): number =>
  Math.max(0, Math.floor((Date.parse(now) - Date.parse(from)) / 60_000));

const id = z.string().min(1);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarihi yazın.");
/** An amount in kuruş, above zero. */
const kurus = z
  .number()
  .int()
  .positive("Tutar sıfırdan büyük olmalı.")
  .max(100_000_000_000);
/** Why something is taken back, as the user writes it. */
const written = z.string().trim().min(1, "Nedenini yazın.").max(300);
/** A reason of the list, with what the user adds to it. */
const chosen = z.object({
  reasonId: z.string(),
  note: z.string().trim().max(200).optional(),
});

export { chosen, day, id, kurus, minutesSince, nothing, written };
