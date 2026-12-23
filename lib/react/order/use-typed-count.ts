import { hasOpenDialog, isTypingTarget } from "@handijitcom/app-kit/react";
import { SCANNER_DEFAULTS } from "@handijitcom/devices";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/** A count typed and forgotten must not fall on the next guest's dish. */
const FORGOTTEN_MS = 5_000;
const MOST_DIGITS = 3;

type TypedCount = {
  /** What was typed for the next product, null when nothing was. */
  readonly count: number | null;
  /** The count of the product added now; the next one starts from one again. */
  readonly take: () => number;
  readonly clear: () => void;
};

/**
 * How many of the next product: digits pressed outside every field. A barcode reader's burst is no
 * count, and one typed before it is kept for the product it reads.
 */
const useTypedCount = (): TypedCount => {
  const [typed, setTyped] = useState("");
  const latest = useRef("");
  const write = useCallback((text: string): void => {
    latest.current = text;
    setTyped(text);
  }, []);
  useEffect(() => {
    if (typed === "") return undefined;
    const timer = setTimeout(() => write(""), FORGOTTEN_MS);
    return () => clearTimeout(timer);
  }, [typed, write]);
  // Listening from the moment the products are seen: a key pressed at once is not lost.
  useLayoutEffect(() => {
    let lastAt = -Infinity;
    let beforeKey = "";
    const onKey = (event: KeyboardEvent): void => {
      const { key, timeStamp } = event;
      const isBurst = timeStamp - lastAt <= SCANNER_DEFAULTS.maxInterKeyMs;
      lastAt = timeStamp;
      if (isTypingTarget(event.target) || hasOpenDialog()) return;
      if (isBurst) {
        write(beforeKey);
        return;
      }
      beforeKey = latest.current;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (/^\d$/.test(key)) {
        const text = `${latest.current}${key}`;
        if (text !== "0" && text.length <= MOST_DIGITS) write(text);
      } else if (key === "Backspace") write(latest.current.slice(0, -1));
      else if (key === "Escape") write("");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [write]);
  return {
    count: typed === "" ? null : Number(typed),
    take: () => {
      const count = latest.current === "" ? 1 : Number(latest.current);
      write("");
      return count;
    },
    clear: () => write(""),
  };
};

export type { TypedCount };
export { useTypedCount };
