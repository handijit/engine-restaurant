import { formatDateTime } from "@handijitcom/app-kit";
import {
  ReasonDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  PatternState,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import { TIP_RULES } from "@handijitcom/engine-restaurant";
import type { TipRule, TipState } from "@handijitcom/engine-restaurant";
import {
  Checkbox,
  ChipGroup,
  DataTable,
  Field,
  FormGridItem,
  MoneyInput,
  ScaledInput,
  Text,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { minutesText, moneyText } from "../kit";
import type { Frame } from "../use-listed";
import { readOnly } from "../parts/cells";

type Share = TipState["shares"][number];

/** Hours with two decimals, as minutes. */
const minutesOf = (hours: number): number => Math.round((hours * 60) / 100);

/** Bahşişi dağıt: among those chosen, equally or by the hours each worked. */
const ShareDialog = ({
  onClose,
  onDone,
  read,
  state: { staff, waiting },
}: {
  /** The tips are read again after each share. */
  readonly read: FormRead;
  readonly state: TipState;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const ask = useAccept();
  const [rule, setRule] = useState<TipRule>("equal");
  const [typed, setAmount] = useState<number | null>();
  const amount = typed === undefined ? waiting : typed;
  const [people, setPeople] = useState<ReadonlySet<string>>(
    () => new Set(staff.map(({ id }) => id))
  );
  const [hours, setHours] = useState<Readonly<Record<string, number | null>>>(
    {}
  );
  return (
    <ActionDialog
      size="standard"
      title="Bahşişi dağıt"
      description={`Dağıtılacak bahşiş ${moneyText(waiting)}. Herkesin payı kasadan nakit verilir.`}
      submitLabel="Dağıt"
      reads={[read]}
      isDirty={
        rule !== "equal" || amount !== waiting || people.size !== staff.length
      }
      fields={["amount", "people"]}
      missing={
        people.size === 0
          ? "En az bir çalışan seçin."
          : amount === null
            ? "Tutarı yazın."
            : undefined
      }
      onClose={onClose}
      onSubmit={async () => {
        const input = {
          rule,
          amount,
          people: [...people].map((id) => ({
            staff: id,
            ...(rule === "hours" ? { minutes: minutesOf(hours[id] ?? 0) } : {}),
          })),
        };
        await ask(input, (yes) =>
          call("staff.tips.distribute", { ...input, ...yes })
        );
        toast.success("Bahşiş dağıtıldı.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={6}>
            <Field label="Nasıl" isRequired>
              {(control) => (
                <ChipGroup
                  {...control}
                  label="Nasıl"
                  options={[...TIP_RULES]}
                  value={rule}
                  onChange={(chosen) => {
                    if (chosen !== null) setRule(chosen);
                  }}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field
              label="Dağıtılacak tutar"
              isRequired
              error={problem("amount")}
            >
              {(control) => (
                <MoneyInput
                  {...control}
                  minorDigits={2}
                  currency="TL"
                  value={amount}
                  onChange={setAmount}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <Field label="Kimlere" isRequired error={problem("people")}>
              {() => (
                <ul className="restaurant-shares">
                  {staff.map(({ id, name }) => (
                    <li key={id}>
                      <Checkbox
                        label={name}
                        checked={people.has(id)}
                        onChange={(event) => {
                          const next = new Set(people);
                          if (event.target.checked) next.add(id);
                          else next.delete(id);
                          setPeople(next);
                        }}
                      />
                      {rule === "hours" && people.has(id) && (
                        <ScaledInput
                          aria-label={`Çalıştığı saat: ${name}`}
                          scaleDigits={2}
                          minFractionDigits={0}
                          min={0}
                          max={2_400}
                          suffix="saat"
                          value={hours[id] ?? null}
                          onChange={(value) =>
                            setHours({ ...hours, [id]: value })
                          }
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** Bahşiş dağıtımı: the staff's money in the till, and what of it was given to them today. */
const TipsTab = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const { call } = useEngine();
  const [isSharing, setSharing] = useState(false);
  const [undone, setUndone] = useState<Share | null>(null);
  const load = useLoad(() => call<TipState>("staff.tips.state"), []);
  const { data: state } = load;
  const canShare =
    state !== null && state.waiting > 0 && state.staff.length > 0;
  return (
    <>
      <ListPage
        {...frame}
        {...(canShare
          ? {
              primaryAction: {
                label: "Bahşişi dağıt",
                isWrite: true,
                onClick: () => setSharing(true),
              },
            }
          : {})}
        panel={
          <PatternState
            isLoading={state === null}
            error={load.error}
            onRetry={load.reload}
          >
            {state !== null && (
              <TableCard
                title={`Dağıtılacak bahşiş ${moneyText(state.waiting)}`}
                footer={
                  <Text>
                    {state.staff.length === 0
                      ? "Dağıtmak için önce Personel bölümünde çalışanları ekleyin."
                      : "Bahşiş ciroya girmez; dağıtılana kadar kasada çalışanların parası olarak durur."}
                  </Text>
                }
              >
                <DataTable<Share>
                  label="Bugün dağıtılan bahşişler"
                  rows={[...state.shares]}
                  getRowKey={({ id }) => id}
                  emptyMessage="Bugün bahşiş dağıtılmadı."
                  columns={readOnly("log", [
                    {
                      key: "name",
                      isWrapped: true,
                      label: "Çalışan",
                      isAlwaysVisible: true,
                      render: ({ isReversed, name }) =>
                        isReversed ? `${name} (geri alındı)` : name,
                    },
                    {
                      key: "at",
                      label: "Saat",
                      render: ({ at }) => formatDateTime(at).slice(-5),
                    },
                    {
                      key: "hours",
                      label: "Çalıştığı süre",
                      render: ({ minutes }) =>
                        minutes === null ? "–" : minutesText(minutes),
                    },
                    {
                      key: "amount",
                      label: "Tutar",
                      isMoney: true,
                      isAlwaysVisible: true,
                      render: ({ amount }) => moneyText(amount),
                    },
                    {
                      key: "act",
                      srLabel: "İşlemler",
                      align: "end",
                      render: (row) =>
                        row.isReversed ? null : (
                          <WriteButton
                            type="button"
                            size={UISize.SMALL}
                            variant={UIVariant.GHOST}
                            aria-label={`Geri al: ${row.name}`}
                            onClick={() => setUndone(row)}
                          >
                            Geri al
                          </WriteButton>
                        ),
                    },
                  ])}
                />
              </TableCard>
            )}
          </PatternState>
        }
      />
      {isSharing && state !== null && (
        <ShareDialog
          state={state}
          read={load}
          onClose={() => setSharing(false)}
          onDone={load.reload}
        />
      )}
      {undone !== null && (
        <ReasonDialog
          title={`Bahşişi geri al · ${undone.name}`}
          description={`${moneyText(undone.amount)} kasaya geri konur ve yeniden dağıtılabilir.`}
          submitLabel="Geri al"
          onClose={() => setUndone(null)}
          onSubmit={async (reason) => {
            await call("staff.tips.takeBack", { share: undone.id, reason });
            toast.success("Bahşiş geri alındı.");
            setUndone(null);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { TipsTab };
