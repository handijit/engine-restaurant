import { useEngine } from "@handijitcom/app-kit/program-react";
import { CollectDialog } from "@handijitcom/app-kit/react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import { toast } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { useDrawer, usePrintPaper } from "../devices";
import { moneyText } from "../kit";
import { useTendersOr } from "./tender";

/** Tahsil et: the oldest debt closes first; a part may be paid. */
const CollectFor = ({
  contact,
  onClose,
  onCollected,
  suggested,
}: {
  readonly contact: { readonly id: string; readonly name: string };
  /** What is owed. */
  readonly suggested: number;
  readonly onClose: () => void;
  readonly onCollected: () => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const ask = useAccept();
  const printPaper = usePrintPaper();
  const openDrawer = useDrawer();
  const tenders = useTendersOr(onClose);
  const ways = tenders.filter(({ kind }) => kind !== "credit");
  if (ways.length === 0) return null;
  return (
    <CollectDialog<string>
      isOpen
      testId="collect-dialog"
      title={`Tahsil et · ${contact.name}`}
      suggested={suggested}
      methods={ways.map(({ id, name }) => ({
        value: id,
        label: name,
        needsBank: false,
      }))}
      onClose={onClose}
      onCollect={async ({ amount, method }) => {
        const input = { contact: contact.id, amount, tender: method };
        const { id } = await ask(input, (yes) =>
          call<{ id: string }>("billing.collect", { ...input, ...yes })
        );
        toast.success(`${moneyText(amount)} tahsil edildi.`, {
          action: {
            label: "Makbuzu yazdır",
            onClick: () =>
              void printPaper({ output: OUTPUT.receipt, record: id }),
          },
        });
        if (ways.find((way) => way.id === method)?.opensDrawer === true)
          void openDrawer();
        onCollected();
      }}
    />
  );
};

export { CollectFor };
