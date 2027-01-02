import {
  ReasonDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import type {
  CourierAccount,
  CourierSettlement,
  CourierState,
} from "@handijitcom/engine-restaurant";
import {
  Alert,
  DataTable,
  EmptyState,
  Field,
  FormGridItem,
  MoneyInput,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { usePrintPaper } from "../devices";
import { moneyText, timeText, useWrite } from "../kit";
import { readOnly } from "../parts/cells";

type Dialog =
  | { readonly kind: "float" | "settle"; readonly of: CourierAccount }
  | { readonly kind: "reverse"; readonly of: CourierSettlement };

/** What was counted against what should be there. */
const differenceText = (difference: number): string =>
  difference === 0
    ? "Tamam"
    : `${moneyText(Math.abs(difference))} ${difference < 0 ? "eksik" : "fazla"}`;

const FloatDialog = ({
  courier: { id, name },
  onClose,
  onDone,
}: {
  readonly courier: CourierAccount;
  readonly onDone: () => void;
  readonly onClose: () => void;
}): ReactElement => {
  const ask = useAccept();
  const write = useWrite();
  const [amount, setAmount] = useState<number | null>(null);
  return (
    <ActionDialog
      title="Kuryeye para üstü ver"
      description={name}
      submitLabel="Ver"
      fields={["amount"]}
      isDirty={amount !== null}
      missing={(amount ?? 0) > 0 ? undefined : "Tutarı yazın."}
      onClose={onClose}
      onSubmit={async () => {
        const input = { courier: id, amount };
        await ask(input, (yes) =>
          write(
            "delivery.float",
            { ...input, ...yes },
            { done: "Para üstü verildi." }
          )
        );
        onDone();
      }}
    >
      {(problem) => (
        <FormGridItem span={12}>
          <Field
            label="Tutar"
            isRequired
            error={problem("amount")}
            hint="Kasadan çıkar, kuryedeki paraya eklenir. Parası teslim alınırken geri gelir."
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
      )}
    </ActionDialog>
  );
};

const SettleDialog = ({
  courier: { cash, id, name, onTheWay },
  onClose,
  onDone,
}: {
  readonly courier: CourierAccount;
  readonly onDone: () => void;
  readonly onClose: () => void;
}): ReactElement => {
  const write = useWrite();
  const print = usePrintPaper();
  const [counted, setCounted] = useState<number | null>(null);
  return (
    <ActionDialog
      title="Kuryedeki parayı teslim al"
      description={name}
      submitLabel="Parayı teslim al"
      fields={["counted"]}
      isDirty={counted !== null}
      missing={counted === null ? "Teslim edilen parayı yazın." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        const settled = await write<{ id: string }>("delivery.settle", {
          courier: id,
          counted,
        });
        toast.success(`Para teslim alındı: ${name}.`, {
          action: {
            label: "Yazdır",
            onClick: () =>
              void print({
                output: OUTPUT.courierStatement,
                record: settled.id,
              }),
          },
        });
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field
              label="Teslim edilen nakit"
              isRequired
              error={problem("counted")}
              hint={`Teslim etmesi gereken ${moneyText(cash)}. Parayı sayıp yazın.`}
            >
              {(control) => (
                <MoneyInput
                  {...control}
                  minorDigits={2}
                  currency="TL"
                  value={counted}
                  onChange={setCounted}
                />
              )}
            </Field>
          </FormGridItem>
          {counted !== null && counted !== cash && (
            <FormGridItem span={12}>
              <Alert tone="warning" variant="inline">
                {`${differenceText(counted - cash)}. Fark kasa hareketlerine yazılır.`}
              </Alert>
            </FormGridItem>
          )}
          {onTheWay > 0 && (
            <FormGridItem span={12}>
              <Alert tone="info" variant="inline">
                {`Yolda ${String(onTheWay)} siparişi daha var; onların parası sonraki teslime kalır.`}
              </Alert>
            </FormGridItem>
          )}
        </>
      )}
    </ActionDialog>
  );
};

/** Kuryedeki para: the cash of the doors by courier, and what was handed over today. */
const Couriers = (): ReactElement => {
  const { call } = useEngine();
  const print = usePrintPaper();
  const write = useWrite();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useLoad(() => call<CourierState>("delivery.couriers"), []);
  const close = (): void => setDialog(null);
  const { couriers, settlements } = load.data ?? {
    couriers: [],
    settlements: [],
  };
  return (
    <PatternState
      isLoading={load.data === null}
      error={load.error}
      onRetry={load.reload}
    >
      <div className="restaurant-stack">
        <TableCard title="Kuryeler">
          {couriers.length === 0 ? (
            <EmptyState
              title="Henüz kurye yok."
              description="Personel bölümünde görevi “Kurye” olan bir çalışan ekleyin."
            />
          ) : (
            <DataTable<CourierAccount>
              label="Kuryeler"
              rows={[...couriers]}
              getRowKey={({ id }) => id}
              columns={readOnly("computed", [
                {
                  key: "name",
                  isWrapped: true,
                  label: "Kurye",
                  isAlwaysVisible: true,
                  render: ({ name }) => name,
                },
                {
                  key: "way",
                  label: "Yolda",
                  isNumeric: true,
                  render: ({ onTheWay }) => String(onTheWay),
                },
                {
                  key: "delivered",
                  label: "Teslim ettiği",
                  isNumeric: true,
                  render: ({ delivered }) => String(delivered),
                },
                {
                  key: "cash",
                  label: "Yanındaki nakit",
                  isMoney: true,
                  isAlwaysVisible: true,
                  render: ({ cash }) => (cash === 0 ? "–" : moneyText(cash)),
                },
                {
                  key: "actions",
                  srLabel: "İşlemler",
                  align: "end",
                  isAlwaysVisible: true,
                  render: (courier) => (
                    <div className="restaurant-row-actions">
                      <WriteButton
                        type="button"
                        size={UISize.SMALL}
                        variant={UIVariant.GHOST}
                        aria-label={`Para üstü ver: ${courier.name}`}
                        onClick={() =>
                          setDialog({ kind: "float", of: courier })
                        }
                      >
                        Para üstü ver
                      </WriteButton>
                      <WriteButton
                        type="button"
                        size={UISize.SMALL}
                        variant={UIVariant.SECONDARY}
                        aria-label={`Parayı teslim al: ${courier.name}`}
                        disabled={courier.cash === 0 && courier.delivered === 0}
                        disabledReason="Teslim alınacak para ya da sipariş yok."
                        onClick={() =>
                          setDialog({ kind: "settle", of: courier })
                        }
                      >
                        Parayı teslim al
                      </WriteButton>
                    </div>
                  ),
                },
              ])}
            />
          )}
        </TableCard>
        {settlements.length > 0 && (
          <TableCard title="Bugün teslim alınan paralar">
            <DataTable<CourierSettlement>
              label="Bugün teslim alınan paralar"
              rows={[...settlements]}
              getRowKey={({ id }) => id}
              columns={readOnly("log", [
                {
                  key: "at",
                  label: "Saat",
                  render: ({ at }) => timeText(at),
                },
                {
                  key: "courier",
                  isWrapped: true,
                  label: "Kurye",
                  isAlwaysVisible: true,
                  render: ({ courier }) => courier,
                },
                {
                  key: "expected",
                  label: "Beklenen",
                  isMoney: true,
                  render: ({ expected }) => moneyText(expected),
                },
                {
                  key: "counted",
                  label: "Teslim edilen",
                  isMoney: true,
                  isAlwaysVisible: true,
                  render: ({ counted }) => moneyText(counted),
                },
                {
                  key: "difference",
                  label: "Fark",
                  render: ({ difference, isReversed }) =>
                    isReversed ? (
                      <StatusBadge tone="neutral">Geri alındı</StatusBadge>
                    ) : (
                      <StatusBadge
                        tone={
                          difference === 0
                            ? "success"
                            : difference < 0
                              ? "danger"
                              : "warning"
                        }
                      >
                        {differenceText(difference)}
                      </StatusBadge>
                    ),
                },
                {
                  key: "actions",
                  srLabel: "İşlemler",
                  align: "end",
                  render: (settlement) =>
                    settlement.isReversed ? null : (
                      <div className="restaurant-row-actions">
                        <WriteButton
                          isWrite={false}
                          type="button"
                          size={UISize.SMALL}
                          variant={UIVariant.GHOST}
                          aria-label={`Yazdır: ${settlement.courier}`}
                          onClick={() =>
                            print({
                              output: OUTPUT.courierStatement,
                              record: settlement.id,
                            })
                          }
                        >
                          Yazdır
                        </WriteButton>
                        <WriteButton
                          type="button"
                          size={UISize.SMALL}
                          variant={UIVariant.GHOST}
                          aria-label={`Geri al: ${settlement.courier}`}
                          onClick={() =>
                            setDialog({ kind: "reverse", of: settlement })
                          }
                        >
                          Geri al
                        </WriteButton>
                      </div>
                    ),
                },
              ])}
            />
          </TableCard>
        )}
      </div>
      {dialog?.kind === "float" && (
        <FloatDialog courier={dialog.of} onDone={load.reload} onClose={close} />
      )}
      {dialog?.kind === "settle" && (
        <SettleDialog
          courier={dialog.of}
          onDone={load.reload}
          onClose={close}
        />
      )}
      {dialog?.kind === "reverse" && (
        <ReasonDialog
          title="Teslim alınan parayı geri al"
          description={`${dialog.of.courier}, ${moneyText(dialog.of.counted)}`}
          submitLabel="Geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await write(
              "delivery.settle.reverse",
              { settlement: dialog.of.id, reason },
              { done: "Paranın teslim alınması geri alındı." }
            );
            close();
            load.reload();
          }}
        />
      )}
    </PatternState>
  );
};

export { Couriers };
