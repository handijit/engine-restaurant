import { formatDay } from "@handijitcom/app-kit";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  PatternState,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import type { ClaimAccount } from "@handijitcom/engine-restaurant";
import {
  Checkbox,
  DataTable,
  DateField,
  EmptyState,
  Field,
  FormGridItem,
  MoneyInput,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { Fact, moneyText } from "../kit";
import type { Frame } from "../use-listed";
import { readOnly } from "../parts/cells";

const sum = (values: readonly number[]): number =>
  values.reduce((total, each) => total + each, 0);

/** What a card's company paid into the bank: which payments of it, and what it kept. */
const SettleDialog = ({
  claim: { account, name, rows },
  onClose,
  onDone,
  read,
}: {
  /** The claims are read again after each one that was paid. */
  readonly read: FormRead;
  readonly claim: ClaimAccount;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const days = [...new Set(rows.map(({ date }) => date))];
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [kept, setKept] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const paid = rows.filter((row) => !left.has(row.date));
  const gross = sum(paid.map(({ amount }) => amount));
  const commission = kept ?? sum(paid.map((row) => row.commission));
  return (
    <ActionDialog
      title={`${name}: bankaya yatan`}
      description="Yatan günleri işaretli bırakın. Kesilen komisyonu dekonttaki gibi yazın."
      size="standard"
      submitLabel="Bankaya yaz"
      reads={[read]}
      isDirty={left.size > 0 || kept !== null}
      fields={["commission", "date"]}
      missing={paid.length === 0 ? "Yatan günü seçin." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        const { net } = await call<{ net: number }>("treasury.claims.settle", {
          account,
          movements: paid.map(({ id }) => id),
          commission,
          date,
        });
        toast.success(`${moneyText(net)} bankaya yazıldı.`);
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <div role="group" aria-label="Satış günleri">
              {days.map((day) => {
                const ofDay = rows.filter((row) => row.date === day);
                return (
                  <Checkbox
                    key={day}
                    label={`${formatDay(day)}, ${moneyText(sum(ofDay.map(({ amount }) => amount)))}`}
                    checked={!left.has(day)}
                    onChange={(event) => {
                      const next = new Set(left);
                      if (event.target.checked) next.delete(day);
                      else next.add(day);
                      setLeft(next);
                      setKept(null);
                    }}
                  />
                );
              })}
            </div>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Yattığı gün" isRequired error={problem("date")}>
              {(control) => (
                <DateField
                  {...control}
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Kesilen komisyon" error={problem("commission")}>
              {(control) => (
                <MoneyInput
                  {...control}
                  minorDigits={2}
                  currency="TL"
                  value={commission}
                  onChange={(value) => setKept(value ?? 0)}
                />
              )}
            </Field>
          </FormGridItem>
          <Fact label="Satış" span={6} value={moneyText(gross)} />
          <Fact
            label="Bankaya geçen"
            span={6}
            value={moneyText(gross - commission)}
          />
        </>
      )}
    </ActionDialog>
  );
};

/** Kart alacakları: what the banks and the meal cards' companies have not paid out yet. */
const ClaimsTab = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const { call } = useEngine();
  const [settling, setSettling] = useState<ClaimAccount | null>(null);
  const load = useLoad(
    () => call<readonly ClaimAccount[]>("treasury.claims"),
    []
  );
  const rows = load.data ?? [];
  return (
    <>
      <ListPage
        {...frame}
        panel={
          <PatternState
            isLoading={load.data === null}
            error={load.error}
            onRetry={load.reload}
          >
            <TableCard
              title={
                rows.length === 0
                  ? "Kart alacakları"
                  : `Bankaya yatacak ${moneyText(sum(rows.map(({ balance }) => balance)))}`
              }
            >
              {rows.length === 0 ? (
                <EmptyState
                  title="Bekleyen alacak yok."
                  description="Kartla ve yemek kartıyla alınan ödemeler bankaya yatana kadar burada durur."
                />
              ) : (
                <DataTable<ClaimAccount>
                  label="Kart alacakları"
                  rows={[...rows]}
                  getRowKey={({ account }) => account}
                  columns={readOnly("computed", [
                    {
                      key: "name",
                      isWrapped: true,
                      label: "Ödeme türü",
                      isAlwaysVisible: true,
                      render: ({ name }) => name,
                    },
                    {
                      key: "count",
                      label: "Bekleyen ödeme",
                      isNumeric: true,
                      render: ({ rows: pending }) => pending.length,
                    },
                    {
                      key: "since",
                      label: "En eskisi",
                      render: ({ rows: [oldest] }) =>
                        oldest === undefined ? "–" : formatDay(oldest.date),
                    },
                    {
                      key: "balance",
                      label: "Alacak",
                      isMoney: true,
                      isAlwaysVisible: true,
                      render: ({ balance }) => moneyText(balance),
                    },
                    {
                      key: "act",
                      srLabel: "İşlemler",
                      align: "end",
                      isPrintHidden: true,
                      render: (claim) => (
                        <WriteButton
                          type="button"
                          size={UISize.SMALL}
                          variant={UIVariant.GHOST}
                          aria-label={`Bankaya yattı: ${claim.name}`}
                          onClick={() => setSettling(claim)}
                        >
                          Bankaya yattı
                        </WriteButton>
                      ),
                    },
                  ])}
                />
              )}
            </TableCard>
          </PatternState>
        }
      />
      {settling !== null && (
        <SettleDialog
          claim={settling}
          read={load}
          onClose={() => setSettling(null)}
          onDone={load.reload}
        />
      )}
    </>
  );
};

export { ClaimsTab };
