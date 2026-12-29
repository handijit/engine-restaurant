import { formatDay } from "@handijitcom/app-kit";
import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ChargeDialog,
  useAcceptQuestion,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import type { AcceptedAnswers, Charge } from "@handijitcom/app-kit/react";
import { FormGrid, toast, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { Fact, moneyText } from "./kit";

type HandDebtDialogProps = {
  /** Whose debt it is. */
  readonly contact: { readonly id: string; readonly name: string };
  /** The debt opened from the statement; left out, a new one is written. */
  readonly debt?: string | undefined;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

/** The notice of each debt's last change: only the last one can be taken back. */
const notices = new Map<string, number>();

const isSame = (one: Charge | null, other: Charge | null): boolean =>
  one?.amount === other?.amount &&
  one?.date === other?.date &&
  one?.description === other?.description;

/**
 * "Borç yaz": a debt that comes from no order and no invoice. One opened from the statement is
 * shown, corrected or deleted; each of the three is taken back from its message.
 */
const HandDebtDialog = ({
  contact: { id: contact, name },
  debt,
  onClose,
  onDone,
}: HandDebtDialogProps): ReactElement => {
  const { call } = useEngine();
  const ask = useAcceptQuestion();
  const [isCorrected, setCorrected] = useState(false);
  const read = (id: string): Promise<Charge | null> =>
    call<Charge | null>("party.charge.get", { charge: id });
  const load = useLoad(
    () => (debt === undefined ? Promise.resolve(null) : read(debt)),
    [debt]
  );
  /**
   * Writes it and says so; a question answered "Düzelt" writes nothing. The answer is wrapped, for a
   * write that answers null is no question given up. "Geri al" is of the debt as
   * this left it: the notice of an earlier change closes, and pressed after another change it says
   * so and writes nothing.
   */
  const write = async <T,>(
    said: string,
    run: (yes: AcceptedAnswers) => Promise<T>,
    idOf: (written: T) => string,
    back?: (written: T) => (yes: AcceptedAnswers) => Promise<unknown>
  ): Promise<void> => {
    const answer = await ask(async (yes) => ({ written: await run(yes) }));
    if (answer === null) return;
    const { written } = answer;
    const id = idOf(written);
    const earlier = notices.get(id);
    if (earlier !== undefined) toast.dismiss(earlier);
    notices.delete(id);
    if (back === undefined) toast.success(said);
    else {
      const left = await read(id);
      const undo = async (): Promise<void> => {
        if (isSame(await read(id), left))
          await write("Geri alındı.", back(written), () => id);
        else toast.warning("Bu borç sonradan değişti; geri alınmadı.");
      };
      notices.set(
        id,
        toast.success(said, {
          action: {
            label: "Geri al",
            onClick: () =>
              void undo().catch((error: unknown) =>
                toast.error(sayError(error))
              ),
          },
        })
      );
    }
    onDone();
  };
  if (debt === undefined)
    return (
      <ChargeDialog
        party={name}
        onClose={onClose}
        onSave={(charge) =>
          write(
            `${moneyText(charge.amount)} borç yazıldı.`,
            () => call<{ id: string }>("party.charge", { contact, ...charge }),
            ({ id }) => id,
            ({ id }) =>
              (yes) =>
                call("party.charge.reverse", { charge: id, ...yes })
          )
        }
        testId="charge-dialog"
      />
    );
  if (isCorrected && load.data !== null)
    return (
      <ChargeDialog
        party={name}
        value={load.data}
        onClose={onClose}
        onSave={(charge) =>
          write(
            "Borç düzeltildi.",
            (yes) =>
              call<Charge>("party.charge.change", {
                charge: debt,
                ...charge,
                ...yes,
              }),
            () => debt,
            (was) => (yes) =>
              call("party.charge.change", { ...was, charge: debt, ...yes })
          )
        }
        testId="charge-dialog"
      />
    );
  const found = load.data;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Borç · ${name}`}
      cancelLabel="Kapat"
      submitLabel="Düzelt"
      isSubmitDisabled={found === null}
      onSubmit={() => setCorrected(true)}
      reads={[load]}
      footerNote={
        found === null ? undefined : (
          <WriteButton
            type="button"
            variant={UIVariant.DANGER}
            onClick={() =>
              write(
                "Borç silindi.",
                (yes) =>
                  call<Charge>("party.charge.reverse", {
                    charge: debt,
                    ...yes,
                  }),
                () => debt,
                (was) => () => call("party.charge", { ...was, contact })
              ).catch((error: unknown) => {
                toast.error(sayError(error));
              })
            }
          >
            Sil
          </WriteButton>
        )
      }
      size="compact"
      testId="hand-debt"
    >
      {found === null ? (
        <p>
          {load.isLoading
            ? "Açılıyor"
            : "Bu borç silinmiş; dökümde iki satırı durur."}
        </p>
      ) : (
        <FormGrid>
          <Fact label="Tutar" value={moneyText(found.amount)} />
          <Fact label="Tarih" value={formatDay(found.date)} />
          <Fact label="Açıklama" value={found.description} span={12} />
        </FormGrid>
      )}
    </WriteFormDialog>
  );
};

export { HandDebtDialog };
