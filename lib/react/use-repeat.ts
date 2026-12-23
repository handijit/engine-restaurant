import { useEffect, useRef } from "react";

/** Does something again every so many seconds while the screen is open. */
const useRepeat = (seconds: number, work: () => void): void => {
  const latest = useRef(work);
  useEffect(() => {
    latest.current = work;
  });
  useEffect(() => {
    const timer = setInterval(() => latest.current(), seconds * 1_000);
    return () => clearInterval(timer);
  }, [seconds]);
};

export { useRepeat };
