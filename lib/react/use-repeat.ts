import { DataRoundContext } from "@handijitcom/app-kit/react";
import { useContext, useEffect, useRef } from "react";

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

/** Does something again when another window of the program wrote (the kitchen's own). */
const useOtherWindow = (work: () => void): void => {
  const round = useContext(DataRoundContext);
  const latest = useRef({ round, work });
  useEffect(() => {
    const isNew = latest.current.round !== round;
    latest.current = { round, work };
    if (isNew) work();
  });
};

export { useOtherWindow, useRepeat };
