import type { ProgramBridge } from "@handijitcom/app-kit";
import { sayError } from "@handijitcom/app-kit/program-react";
import { toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { createContext, useContext } from "react";

const BridgeContext = createContext<ProgramBridge | null>(null);

/** Gives the screens the bridge to the main process, for the engine's own printing channels. */
const DevicesProvider = ({
  bridge,
  children,
}: {
  readonly bridge: ProgramBridge;
  readonly children: ReactNode;
}): ReactElement => (
  <BridgeContext.Provider value={bridge}>{children}</BridgeContext.Provider>
);

/** Calls a channel of the main process. */
const useDevices = (): (<T>(
  channel: string,
  input?: unknown
) => Promise<T>) => {
  const bridge = useContext(BridgeContext) as ProgramBridge;
  return async <T,>(channel: string, input?: unknown) =>
    (await bridge.invoke(channel, input)) as T;
};

/**
 * Prints the kitchen's slips on their stations' printers. The order is sent either way: a slip no
 * printer took is said and waits on the kitchen's screen. Answers whether all came out.
 */
const usePrintSlips = (): ((
  tickets: readonly string[]
) => Promise<boolean>) => {
  const ask = useDevices();
  return async (tickets) => {
    if (tickets.length === 0) return true;
    try {
      const { failed, onBackup } = await ask<{
        failed: readonly string[];
        onBackup: readonly string[];
      }>("hardware:slips", { tickets });
      if (onBackup.length > 0)
        toast.warning(
          `${onBackup.join(", ")} fişi yedek yazıcıdan çıktı. Asıl yazıcıyı kontrol edin.`
        );
      if (failed.length > 0)
        toast.error(
          `${failed.join(", ")} fişi basılamadı. Yazıcıyı kontrol edip “Mutfak ekranı”ndan yeniden basın.`
        );
      return failed.length === 0;
    } catch (error) {
      toast.error(sayError(error));
      return false;
    }
  };
};

export { DevicesProvider, useDevices, usePrintSlips };
