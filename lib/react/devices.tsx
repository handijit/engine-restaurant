import type { ProgramBridge } from "@handijitcom/app-kit";
import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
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

type Paper = { readonly output: string; readonly record: string };

/**
 * Prints a paper of the till: on the till's printer when one is chosen, else it is shown to be
 * printed. `isQuiet`: printed by itself after a payment; without a printer nothing is shown.
 */
const usePrintPaper = (): ((
  paper: Paper,
  isQuiet?: boolean
) => Promise<void>) => {
  const ask = useDevices();
  const { print } = useEngine();
  return async (paper, isQuiet = false) => {
    try {
      const { error, hasPrinter } = await ask<{
        hasPrinter: boolean;
        error: string | null;
      }>("hardware:receipt", paper);
      if (error !== null) toast.error(error);
      if (!hasPrinter && !isQuiet) await print(paper);
    } catch (error) {
      toast.error(sayError(error));
    }
  };
};

/** Opens the cash drawer, when there is one; the money is written either way. */
const useDrawer = (): (() => Promise<void>) => {
  const ask = useDevices();
  return async () => {
    try {
      const { error } = await ask<{ error: string | null }>("hardware:drawer");
      if (error !== null) toast.warning(error);
    } catch (error) {
      toast.warning(sayError(error));
    }
  };
};

/** Opens the kitchen's screen in a window of its own, which goes to the second monitor. */
const useKitchenWindow = (): (() => Promise<void>) => {
  const ask = useDevices();
  return async () => {
    try {
      const { isOpen } = await ask<{ isOpen: boolean }>(
        "hardware:kitchen-window"
      );
      if (isOpen)
        toast.success(
          "Mutfak ekranı ayrı pencerede açıldı. İkinci monitöre taşıyın; yeri hatırlanır."
        );
      else
        toast.warning(
          "Ayrı pencere, kayıtlar açıldıktan ve lisans anahtarı girildikten sonra açılır."
        );
    } catch (error) {
      toast.error(sayError(error));
    }
  };
};

export {
  DevicesProvider,
  useDevices,
  useDrawer,
  useKitchenWindow,
  usePrintPaper,
  usePrintSlips,
};
