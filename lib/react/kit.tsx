import type { Period } from "@handijitcom/app-kit";
import { formatDateTime, formatMoney } from "@handijitcom/app-kit";
import {
  sayError,
  useEngine,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import { FormGridItem, ReadOnlyValue as Value, toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useRef, useState } from "react";

/** A record list's page as `<record>:list` answers it. */
type Page<Row> = {
  readonly rows: readonly Row[];
  readonly total: number;
  /** The count of a search stopped at its limit: there are more than `total`. */
  readonly isTotalCapped?: boolean;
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
  /**
   * Pressed many times in a row (the kitchen's "Hazır"): the message takes the place of the one before
   * it and goes sooner, for with "Geri al" they lie over the buttons pressed next. The screen itself
   * must have a way back.
   */
  readonly isRepeated?: boolean;
  /** The act "Geri al" does instead, of a write that only a reversing one puts right. */
  readonly reverse?: (() => Promise<void>) | undefined;
};

/** How long the message of a repeated press stays (ms). */
const REPEATED_FOR = 5_000;
/** The last message of a press that is repeated. */
let repeated: number | null = null;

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
  const turnBack = async (reverse: () => Promise<void>): Promise<void> => {
    try {
      await reverse();
      takenBack();
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  return async <T,>(
    channel: string,
    input?: unknown,
    { done, isRepeated = false, onUndone, reverse }: RunOptions = {}
  ) => {
    const before = onUndone === undefined ? null : await lastStep();
    const answer = await call<T>(channel, input);
    const step = onUndone === undefined ? null : await lastStep();
    if (done !== undefined) {
      if (isRepeated && repeated !== null) toast.dismiss(repeated);
      const said = toast.success(done, {
        ...(isRepeated ? { duration: REPEATED_FOR } : {}),
        ...(reverse !== undefined
          ? {
              action: {
                label: "Geri al",
                onClick: () => void turnBack(reverse),
              },
            }
          : onUndone === undefined || step === null || step === before
            ? {}
            : {
                action: {
                  label: "Geri al",
                  onClick: () => void undo(step, onUndone),
                },
              }),
      });
      if (isRepeated) repeated = said;
    }
    return answer;
  };
};

/**
 * Runs a write from a button: one at a time, its refusal said in a message, its result returned
 * (undefined when it was refused). `isBusy` from the press until it is said: the button that was
 * pressed shows it (`isLoading`).
 */
const useRun = (): {
  readonly isBusy: boolean;
  readonly run: <T>(
    channel: string,
    input?: unknown,
    options?: RunOptions
  ) => Promise<T | undefined>;
} => {
  const write = useWrite();
  const [isBusy, setBusy] = useState(false);
  const running = useRef(false);
  return {
    isBusy,
    run: async <T,>(
      channel: string,
      input?: unknown,
      options: RunOptions = {}
    ) => {
      if (running.current) return undefined;
      running.current = true;
      setBusy(true);
      try {
        return await write<T>(channel, input, options);
      } catch (error) {
        toast.error(sayError(error));
        return undefined;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
  };
};

export type { Page, RunOptions };
/** One line of a tab about its list, over the table. */
const TabNote = ({ children }: { readonly children: string }): ReactElement => (
  <p className="restaurant-tab-note">{children}</p>
);

/** The days a channel is asked for: an open end says nothing. */
const daysOf = (
  period: Period | undefined
): { readonly from?: string; readonly to?: string } => ({
  ...(period?.from ? { from: period.from } : {}),
  ...(period?.to ? { to: period.to } : {}),
});

export {
  daysOf,
  TabNote,
  Fact,
  labelIn,
  minutesText,
  moneyText,
  timeText,
  useRun,
  useWrite,
};
