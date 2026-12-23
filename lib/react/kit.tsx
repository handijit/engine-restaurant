import { formatDateTime, formatMoney, totalText } from "@handijitcom/app-kit";
import {
  sayError,
  useEngine,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import { FormGridItem, ReadOnlyValue as Value, toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useRef } from "react";

/** A record list's page as `<record>:list` answers it. */
type Page<Row> = {
  readonly rows: readonly Row[];
  readonly total: number;
  /** The count of a search stopped at its limit: there are more than `total`. */
  readonly isTotalCapped?: boolean;
};

/** The most rows a list draws; past it the search narrows. */
const LIST_LIMIT = 200;

/** The count under a list: how many there are, and how many of them are drawn. */
const countText = (page: Page<unknown> | null, noun: string): string | null => {
  if (page === null) return null;
  const all = `${totalText(page)} ${noun}`;
  return page.rows.length < page.total
    ? `${all}, ilk ${String(page.rows.length)} satır; gerisi için arayın`
    : all;
};

/** An amount in kuruş. */
const moneyText = (kurus: number): string => formatMoney(kurus as never);

/** The hour of a moment, as the clock on the wall says it. */
const timeText = (at: string): string => formatDateTime(at).slice(-5);

/** How long something took: "45 dk", "2 sa 5 dk", "1 gün 3 sa". */
const minutesText = (minutes: number): string => {
  const units: readonly (readonly [number, string])[] =
    minutes < 24 * 60
      ? [
          [Math.floor(minutes / 60), "sa"],
          [minutes % 60, "dk"],
        ]
      : [
          [Math.floor(minutes / (24 * 60)), "gün"],
          [Math.floor(minutes / 60) % 24, "sa"],
        ];
  return (
    units
      .filter(([count]) => count > 0)
      .map(([count, unit]) => `${String(count)} ${unit}`)
      .join(" ") || "0 dk"
  );
};

const labelIn = (
  options: readonly { readonly value: string; readonly label: string }[],
  value: string
): string => options.find((option) => option.value === value)?.label ?? "";

/** What is owed as a list says it: a debt of the place's own says so. */
const owedText = (balance: number): string =>
  balance === 0
    ? "–"
    : balance > 0
      ? moneyText(balance)
      : `${moneyText(0 - balance)} alacaklı`;
/** A value of a record's card with its name; "–" for none. */
const Fact = ({
  label,
  span = 4,
  value,
}: {
  readonly label: string;
  readonly value: ReactNode;
  readonly span?: 4 | 6 | 12;
}): ReactElement => (
  <FormGridItem span={span}>
    <Value label={label} value={value === null || value === "" ? "–" : value} />
  </FormGridItem>
);

type RunOptions = {
  /** What is said when it is done ("Fiyatlar değişti."). */
  readonly done?: string | undefined;
  /** Offers "Geri al" in the message; what is read again after it. */
  readonly onUndone?: (() => void) | undefined;
};

/**
 * Does a write and says that it is done. "Geri al" beside the message takes back that write and no
 * other; a write that changed nothing offers none.
 */
const useWrite = (): (<T>(
  channel: string,
  input?: unknown,
  options?: RunOptions
) => Promise<T>) => {
  const { call } = useEngine();
  // The message stays while the user goes on: whatever screen is open then shows what is there.
  const takenBack = useTakenBack();
  const lastStep = async (): Promise<number | null> =>
    (await call<{ step: number } | null>("core.undo.peek"))?.step ?? null;
  const undo = async (step: number, onUndone: () => void): Promise<void> => {
    try {
      const { label } = await call<{ label: string }>("core.undo", { step });
      toast.success(`Geri alındı: ${label}.`);
      onUndone();
      takenBack();
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  return async <T,>(
    channel: string,
    input?: unknown,
    { done, onUndone }: RunOptions = {}
  ) => {
    const before = onUndone === undefined ? null : await lastStep();
    const answer = await call<T>(channel, input);
    const step = onUndone === undefined ? null : await lastStep();
    if (done !== undefined)
      toast.success(
        done,
        onUndone === undefined || step === null || step === before
          ? {}
          : {
              action: {
                label: "Geri al",
                onClick: () => void undo(step, onUndone),
              },
            }
      );
    return answer;
  };
};

/**
 * Runs a write from a button: one at a time, its refusal said in a message, its result returned
 * (undefined when it was refused).
 */
const useRun = (): (<T>(
  channel: string,
  input?: unknown,
  options?: RunOptions
) => Promise<T | undefined>) => {
  const write = useWrite();
  const running = useRef(false);
  return async <T,>(
    channel: string,
    input?: unknown,
    options: RunOptions = {}
  ) => {
    if (running.current) return undefined;
    running.current = true;
    try {
      return await write<T>(channel, input, options);
    } catch (error) {
      toast.error(sayError(error));
      return undefined;
    } finally {
      running.current = false;
    }
  };
};

export type { Page, RunOptions };
export {
  countText,
  Fact,
  labelIn,
  LIST_LIMIT,
  minutesText,
  moneyText,
  owedText,
  timeText,
  useRun,
  useWrite,
};
