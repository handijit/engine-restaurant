import { instantToZonedTime } from "@handijitcom/date";
import type { OutputName } from "@handijitcom/doc-template/sqlite";
import { OUTPUT_NAMES } from "@handijitcom/engine-restaurant";

/** The company's day of an instant. */
const dayOf = (instant: string): string =>
  instantToZonedTime(new Date(instant)).date;

/** A paper as a file: whose it is as it was printed, the paper, its number or its days. */
const fileOf = (output: string, of: unknown, detail: unknown): OutputName => ({
  of: of as string | null,
  document: OUTPUT_NAMES[output] as string,
  detail: detail as string,
});

/** One without a table is called by its number already ("Sipariş 12"). */
const IS_NUMBERED = /^(?:Sipariş|İade) \d+$/u;
/** A paper of an order: the numbers start again every day, so its day is always said. */
const orderFile = (
  output: string,
  {
    at,
    name,
    no,
  }: {
    readonly name: string;
    readonly no: number | string;
    readonly at: string;
  }
): OutputName =>
  fileOf(
    output,
    name,
    IS_NUMBERED.test(name) ? dayOf(at) : `${String(no)} ${dayOf(at)}`
  );

export { dayOf, fileOf, orderFile };
