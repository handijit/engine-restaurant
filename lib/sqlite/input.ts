import { instantToZonedTime } from "@handijitcom/date";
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

/** The questions the user said yes to: the words refusals carried in `details.accept`. */
const accept = z.array(z.string().max(40)).max(5).default([]);

/** An amount in kuruş that may be nothing. */
const money = z.number().int().min(0).max(100_000_000_000);
/** The payments of an order, each with its tip and the cash handed over. */
const paymentLines = z
  .array(
    z.object({
      tender: id,
      amount: money,
      tip: money.optional(),
      given: money.optional(),
      share: z.string().trim().max(60).optional(),
      /** How many of each line it is for, when the bill is divided by its dishes. */
      items: z.record(id, z.number().int().min(1).max(100_000_000)).optional(),
    })
  )
  .max(50);
/** Whose debt what is left on account becomes, and by when. */
const debtTerms = {
  contactId: id.nullable().optional(),
  dueOn: day.nullable().optional(),
  limitReason: chosen.nullable().optional(),
};
/** Where an order is brought, in how many minutes and for how much. */
const destination = {
  address: id.optional(),
  zone: id.nullable().optional(),
  fee: money.optional(),
  minutes: z.number().int().min(5).max(1_440).nullable().optional(),
  reason: chosen.nullable().optional(),
};

/** An instant on the company's clock, `2026-12-24T20:00`. */
const wallNow = (now: string): string => {
  const { date, time } = instantToZonedTime(new Date(now));
  return `${date}T${time.slice(0, 5)}`;
};

export {
  accept,
  chosen,
  day,
  debtTerms,
  destination,
  id,
  kurus,
  minutesSince,
  money,
  nothing,
  paymentLines,
  wallNow,
  written,
};
