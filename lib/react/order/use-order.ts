import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
import { ONE } from "@handijitcom/engine-restaurant";
import type {
  OrderAnswer,
  OrderKind,
  OrderView,
  RepeatAnswer,
} from "@handijitcom/engine-restaurant";
import { toast } from "@handijitcom/ui";
import { useEffect, useRef, useState } from "react";

import { usePrintSlips } from "../devices";
import { useWrite } from "../kit";

/** What the first dish opens an order with. */
type Opening = {
  readonly kind: OrderKind;
  readonly tableId?: string;
  /** Of an order that leaves the place: whose it is, where it came from and where it goes. */
  readonly contactId?: string | null;
  readonly channel?: string;
  readonly externalRef?: string;
  readonly note?: string;
  readonly delivery?: Readonly<Record<string, unknown>>;
};

type OrderWork = {
  readonly order: OrderView | null;
  /**
   * Does a change after those before it: two quick presses are two dishes, and the second one goes
   * to the order the first opened. A refusal is thrown.
   */
  readonly change: (
    channel: string,
    input: Readonly<Record<string, unknown>>,
    done?: {
      readonly text: string;
      readonly canTakeBack?: boolean;
      /** The channel that takes it back, given the order and `input`, and what is said then. */
      readonly reverse?: {
        readonly channel: string;
        readonly input?: Readonly<Record<string, unknown>>;
        readonly text: string;
      };
    }
  ) => Promise<OrderAnswer>;
  /** The same from a button: a refusal is said in a message. */
  readonly attempt: (
    ...asked: Parameters<OrderWork["change"]>
  ) => Promise<void>;
  readonly add: (line: Readonly<Record<string, unknown>>) => Promise<void>;
  /** Adds what the same customer ordered last; a refusal is said in a message. */
  readonly repeat: () => Promise<void>;
  /** One less of a line that still waits; the last one takes the line with it. */
  readonly less: (line: string) => Promise<void>;
  /** Marks what is ready as given. */
  /** Marks lines as served, or as ready again when they were not. */
  readonly serve: (
    lines: readonly string[],
    isServed?: boolean
  ) => Promise<void>;
  /** Moves some lines to another order; this one stays on the screen. */
  readonly moveLines: (
    input: Readonly<Record<string, unknown>>,
    done: string
  ) => Promise<void>;
  /** Reads the order again as it is in the file. */
  readonly reload: () => Promise<void>;
};

const isOpen = ({ status }: OrderView): boolean =>
  status === "open" || status === "bill_requested";

/** The order on the screen and its changes, one after the other. */
const useOrder = (first: OrderView | null, opening: Opening): OrderWork => {
  const { call } = useEngine();
  const write = useWrite();
  const print = usePrintSlips();
  const [order, setOrder] = useState(first);
  /** The last order as it is after the changes done, also a closed one: "Geri al" may open it again. */
  const latest = useRef(first);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const next = <T>(work: () => Promise<T>): Promise<T> => {
    const done = queue.current.then(work);
    queue.current = done.catch(() => undefined);
    return done;
  };
  const show = (now: OrderView): void => {
    latest.current = now;
    setOrder(isOpen(now) ? now : null);
  };
  const reload = (): Promise<void> =>
    next(async () => {
      if (latest.current === null) return;
      show(await call<OrderView>("orders.get", { order: latest.current.id }));
    });
  // Its tab was behind another: what was done to the order meanwhile is read as it comes back.
  const isSeen = useRef(false);
  const again = useRef(reload);
  useEffect(() => {
    again.current = reload;
  });
  useEffect(() => {
    if (isSeen.current) void again.current().catch(() => undefined);
    isSeen.current = true;
  }, []);
  const turnBack = ({
    channel,
    input,
    text,
  }: NonNullable<
    NonNullable<Parameters<OrderWork["change"]>[2]>["reverse"]
  >): Promise<void> =>
    next(async () => {
      const answer = await call<OrderAnswer>(channel, {
        ...input,
        order: (latest.current as OrderView).id,
      });
      void print(answer.tickets);
      show(answer.order);
      toast.success(text);
    });
  const ask = async (
    ...[channel, input, done]: Parameters<OrderWork["change"]>
  ): Promise<OrderAnswer> => {
    const reverse = done?.reverse;
    const answer = await write<OrderAnswer>(
      channel,
      input,
      done === undefined
        ? {}
        : {
            done: done.text,
            reverse:
              reverse === undefined ? undefined : () => turnBack(reverse),
            onUndone:
              done.canTakeBack === true ? () => void reload() : undefined,
          }
    );
    void print(answer.tickets);
    return answer;
  };
  const change: OrderWork["change"] = (...asked) =>
    next(async () => {
      const answer = await ask(...asked);
      show(answer.order);
      return answer;
    });
  const said = async (work: Promise<unknown>): Promise<void> => {
    try {
      await work;
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  /** The order that takes the next dish: the one on the screen, or the one it opens. */
  const into = (): Readonly<Record<string, unknown>> => ({
    order:
      latest.current !== null && isOpen(latest.current)
        ? latest.current.id
        : null,
    open: opening,
  });
  const add = (line: Readonly<Record<string, unknown>>): Promise<void> =>
    next(async () => {
      const { order: now } = await call<OrderAnswer>("orders.line.add", {
        ...into(),
        line,
      });
      show(now);
    });
  const repeat = (): Promise<void> =>
    said(
      next(async () => {
        const { order: now, skipped } = await write<RepeatAnswer>(
          "orders.repeat",
          into(),
          {
            done: "Son sipariş eklendi.",
            // The screen is drawn anew after it; an order it opened is gone.
            onUndone: () => undefined,
          }
        );
        show(now);
        if (skipped.length > 0)
          toast.warning(`Şu an satışta olmayanlar: ${skipped.join(", ")}`);
      })
    );
  return {
    order,
    change,
    attempt: (...asked) => said(change(...asked)),
    add,
    repeat,
    less: (id) =>
      said(
        next(async () => {
          const line = latest.current?.lines.find((each) => each.id === id);
          // Pressed once more than there were.
          if (line === undefined) return;
          show(
            (
              await (line.qty > ONE
                ? ask("orders.line.change", { line: id, delta: -ONE })
                : ask(
                    "orders.line.drop",
                    { line: id },
                    { text: `${line.name} silindi.`, canTakeBack: true }
                  ))
            ).order
          );
        })
      ),
    serve: (lines, isServed = true) =>
      said(
        next(async () => {
          const { id } = latest.current as OrderView;
          await write(
            "kitchen.mark",
            { lines, status: isServed ? "served" : "ready" },
            {
              done: isServed ? "Servis edildi." : "Yeniden hazır görünüyor.",
              onUndone: () => void reload(),
            }
          );
          show(await call<OrderView>("orders.get", { order: id }));
        })
      ),
    moveLines: (input, text) =>
      next(async () => {
        const { id } = latest.current as OrderView;
        await ask("orders.move-lines", { order: id, ...input }, { text });
        show(await call<OrderView>("orders.get", { order: id }));
      }),
    reload,
  };
};

export type { Opening, OrderWork };
export { useOrder };
