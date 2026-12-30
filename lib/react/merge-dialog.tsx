import {
  useEngine,
  useLoad,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import {
  DuplicateNotice,
  formatBalance,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type {
  ContactKindId,
  MergePreview,
} from "@handijitcom/engine-restaurant";
import {
  Alert,
  Checkbox,
  FormGridItem,
  formatPhone,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "./action-dialog";
import { useRun } from "./kit";
import { PersonField } from "./parts/picker";
import type { Route } from "./routes";

type Card = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: ContactKindId;
  readonly phone: string | null;
  readonly tax_number: string | null;
};

/** The message of the last merge: its "Geri al" goes once the merge is taken back, wherever from. */
let offered: number | null = null;

/** Takes a merge back: the card that closed opens again with what was its own. */
const useUnmerge = (onDone: () => void): ((merge: string) => Promise<void>) => {
  const { run } = useRun();
  const takenBack = useTakenBack();
  return async (merge) => {
    const back = await run<Card>("party.duplicates.unmerge", { merge });
    if (back === undefined) return;
    if (offered !== null) toast.dismiss(offered);
    offered = null;
    toast.success(`Birleştirme geri alındı, ${back.name} yeniden açıldı.`);
    onDone();
    takenBack();
  };
};

/** Birleştir: the same person written twice becomes one, their accounts and papers together. */
const MergeDialog = ({
  onClose,
  onMerged,
  person,
}: {
  readonly person: Card;
  readonly onClose: () => void;
  readonly onMerged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const unmerge = useUnmerge(onMerged);
  const navigation = useNavigation<Route>();
  const [other, setOther] = useState<string | null>(null);
  const [isSure, setSure] = useState(false);
  const preview = useLoad(
    () =>
      other === null
        ? Promise.resolve(null)
        : call<MergePreview>("party.duplicates.preview", {
            keep: person.id,
            merge: other,
          }),
    [person.id, other]
  );
  // The one chosen before it is not what is about to be done.
  const plan = preview.isLoading ? null : preview.data;
  const choose = (id: string | null): void => {
    setOther(id);
    setSure(false);
  };
  const found = useLoad(
    () =>
      call<readonly Card[]>("party.duplicates.find", {
        name: person.name,
        ...(person.phone === null ? {} : { phone: person.phone }),
        ...(person.tax_number === null ? {} : { taxNumber: person.tax_number }),
        exclude: person.id,
      }),
    [person.id]
  );
  return (
    <ActionDialog
      title={`Birleştir · ${person.name}`}
      description={`Kalan kayıt: ${person.name}. Seçilen kaydın her şeyi buna geçer, o kayıt kapanır.`}
      submitLabel="Birleştir"
      reads={[preview, found]}
      isDirty={other !== null}
      fields={["merge"]}
      onClose={onClose}
      missing={
        other === null
          ? "Birleştirilecek kaydı seçin."
          : plan === null || !isSure
            ? "Taşınacakları kontrol edip onaylayın."
            : undefined
      }
      onSubmit={async () => {
        await call("party.duplicates.merge", {
          keep: person.id,
          merge: other,
          version: (plan as MergePreview).version,
        });
        offered = toast.success("İki kayıt birleştirildi.", {
          action: {
            label: "Geri al",
            onClick: () => void unmerge(other as string),
          },
        });
        onMerged();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <DuplicateNotice
              title="Aynı kişi olabilecek kayıtlar"
              candidates={(found.data ?? []).map(({ id, name, phone }) => ({
                id,
                label: name,
                detail: phone === null ? "Telefonu yok" : formatPhone(phone),
              }))}
              onOpen={(id) => {
                // Closed first: the page under it stays in its tab, and is come back to without it.
                onClose();
                navigation.navigate({ view: "person", id });
              }}
              onUse={choose}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <PersonField
              kind={person.kind}
              label="Birleştirilecek kayıt"
              canAdd={false}
              value={other}
              onChange={choose}
              isRequired
              error={problem("merge")}
            />
          </FormGridItem>
          {plan !== null && (
            <FormGridItem span={12}>
              <Alert tone="warning" title="Birleştirmeden önce kontrol edin">
                <p>{`Kalan kayıt: ${person.name}. Kapanan kayıt: ${plan.name}.`}</p>
                <p>İki kayıtta da dolu olan ek bilgide kalan kaydınki durur.</p>
                <p>
                  Yanlış kaydı seçtiyseniz, kalan kayda yeni bir işlem yazılana
                  kadar “Birleştirmeyi geri al” ile dönersiniz.
                </p>
                <TotalsList
                  items={[
                    ...plan.moves.map(({ count, label }) => ({
                      term: label,
                      description: String(count),
                    })),
                    {
                      term: "Taşınan kayıt",
                      description: String(
                        plan.moves.reduce((sum, { count }) => sum + count, 0)
                      ),
                    },
                    {
                      term: "Taşınan bakiye",
                      description: formatBalance(plan.balance),
                    },
                    {
                      term: "Birleşince bakiye",
                      description: formatBalance(plan.after),
                      isTotal: true,
                    },
                  ]}
                />
                <Checkbox
                  label="Kontrol ettim, bu iki kayıt birleştirilsin"
                  checked={isSure}
                  onChange={(event) => setSure(event.target.checked)}
                />
              </Alert>
            </FormGridItem>
          )}
        </>
      )}
    </ActionDialog>
  );
};

export { MergeDialog, useUnmerge };
