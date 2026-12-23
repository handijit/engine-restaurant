import { sayError } from "@handijitcom/app-kit/program-react";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import { toast } from "@handijitcom/ui";

import { usePrintPaper } from "../devices";
import { useWrite } from "../kit";

/** Adres fişi: written as the order is now, then printed; another one says it is. */
const useAddressSlip = (): ((order: string) => Promise<void>) => {
  const write = useWrite();
  const print = usePrintPaper();
  return async (order) => {
    try {
      const { seq, slip } = await write<{ slip: string; seq: number }>(
        "delivery.slip",
        { order }
      );
      await print({ output: OUTPUT.addressSlip, record: slip });
      if (seq > 1) toast.success(`${String(seq)}. döküm yazdırıldı.`);
    } catch (error) {
      toast.error(sayError(error));
    }
  };
};

export { useAddressSlip };
