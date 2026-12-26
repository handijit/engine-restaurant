import { useState } from "react";

/**
 * Presses that are all meant, however quick: none is refused while another is on its way, and what
 * they come to is seen from the press on, before anything answers.
 */
const usePending = (): {
  /** What the unanswered presses of this key come to; 0 when all are answered. */
  readonly pendingOf: (key: string) => number;
  readonly follow: (
    key: string,
    by: number,
    work: () => Promise<void>
  ) => Promise<void>;
} => {
  const [pending, setPending] = useState<Readonly<Record<string, number>>>({});
  const add = (key: string, by: number): void =>
    setPending((now) => ({ ...now, [key]: (now[key] ?? 0) + by }));
  return {
    pendingOf: (key) => pending[key] ?? 0,
    follow: async (key, by, work) => {
      add(key, by);
      try {
        await work();
      } finally {
        add(key, -by);
      }
    },
  };
};

export { usePending };
