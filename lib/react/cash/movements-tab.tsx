import type { Period } from "@handijitcom/app-kit";
import { EVERY_DAY, formatDateTime } from "@handijitcom/app-kit";
import {
  ReasonDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  PeriodPicker,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import { CASH_ENTRIES, OUTPUT, SETTING } from "@handijitcom/engine-restaurant";
import type {
  CashEntryKind,
  CashMovement,
  CashState,
  DrawerSettings,
} from "@handijitcom/engine-restaurant";
import {
  DataTable,
  Field,
  FormGridItem,
  Input,
  MoneyInput,
  Select,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { useDrawer, usePrintPaper } from "../devices";
import { daysOf, moneyText, TabNote } from "../kit";
import { PersonField } from "../parts/picker";
import { NO_REASON, ReasonFields, reasonOf } from "../parts/reason-fields";
import { TenderField, useTenders } from "../parts/tender";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";
import { readOnly } from "../parts/cells";

/** Kasa giriş/çıkış: money that no order brings or takes. */
const EntryDialog = ({
  onClose,
  onDone,
}: {
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const printPaper = usePrintPaper();
  const ask = useAccept();
  const { read, tenders } = useTenders();
  const [kind, setKind] = useState<CashEntryKind>("expense");
  const [tender, setTender] = useState<string | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [description, setDescription] = useState("");
  const [contact, setContact] = useState<string | null>(null);
  const isHandOver = kind === "cash_in" || kind === "cash_out";
  const ways = tenders.filter(
    (way) => way.kind === "cash" || (!isHandOver && way.kind === "transfer")
  );
  const chosen = ways.find(({ id }) => id === tender) ?? ways[0];
  return (
    <ActionDialog
      title="Kasa giriş ve çıkış"
      submitLabel="Kaydet"
      reads={[read]}
      isDirty={amount !== null || description !== "" || contact !== null}
      fields={["amount", "contact", "description", "tender"]}
      missing={amount === null ? "Tutarı yazın." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        const input = {
          kind,
          tender: chosen?.id ?? "",
          amount,
          description,
          contact: kind === "supplier" ? contact : null,
        };
        const { id, isReceipt } = await ask(input, (yes) =>
          call<{ id: string; isReceipt: boolean }>("treasury.entry", {
            ...input,
            ...yes,
          })
        );
        toast.success(
          "Kasa hareketi yazıldı.",
          isReceipt
            ? {
                action: {
                  label: "Makbuzu yazdır",
                  onClick: () =>
                    void printPaper({ output: OUTPUT.receipt, record: id }),
                },
              }
            : {}
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={6}>
            <Field label="Ne yapılıyor" isRequired>
              {(control) => (
                <Select
                  {...control}
                  label="Ne yapılıyor"
                  options={CASH_ENTRIES.map(({ label, value }) => ({
                    value,
                    label,
                  }))}
                  value={kind}
                  onChange={setKind}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Tutar" isRequired error={problem("amount")}>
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
          {kind === "supplier" && (
            <FormGridItem span={12}>
              <PersonField
                kind="supplier"
                isRequired
                value={contact}
                onChange={setContact}
                error={problem("contact")}
              />
            </FormGridItem>
          )}
          {ways.length > 1 && (
            <TenderField
              label="Nereden"
              tenders={ways}
              value={chosen?.id ?? null}
              onChange={setTender}
              error={problem("tender")}
            />
          )}
          <FormGridItem span={12}>
            <Field
              label="Açıklama"
              isRequired={kind !== "supplier"}
              error={problem("description")}
            >
              {(control) => (
                <Input
                  {...control}
                  value={description}
                  maxLength={300}
                  placeholder={
                    kind === "expense" ? "Manav alışverişi" : undefined
                  }
                  onChange={(event) => setDescription(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** Çekmeceyi aç: without a payment only with a reason, which stays in the audit. */
const DrawerDialog = ({
  onClose,
}: {
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const openDrawer = useDrawer();
  const [given, setGiven] = useState(NO_REASON);
  return (
    <ActionDialog
      title="Çekmeceyi aç"
      submitLabel="Aç"
      isDirty={given !== NO_REASON}
      fields={["reasonId"]}
      onClose={onClose}
      onSubmit={async () => {
        await call("treasury.drawer.open", reasonOf(given));
        await openDrawer();
      }}
    >
      {(problem) => (
        <ReasonFields
          kind="drawer"
          given={given}
          onChange={setGiven}
          error={problem("reasonId")}
        />
      )}
    </ActionDialog>
  );
};

const stateText = ({ byTender, cash, tips }: CashState): string =>
  [
    `Kasada ${moneyText(cash)}`,
    ...(tips > 0 ? [`dağıtılacak bahşiş ${moneyText(tips)}`] : []),
    ...(byTender.length > 0
      ? [
          `bugünkü satış ${byTender
            .map(({ amount, name }) => `${name} ${moneyText(amount)}`)
            .join(", ")}`,
        ]
      : []),
  ].join(" · ");

/** Kasa hareketleri: what stands in the till, and every movement that brought it there. */
const MovementsTab = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const { call } = useEngine();
  const printPaper = usePrintPaper();
  const [dialog, setDialog] = useState<
    "entry" | "drawer" | CashMovement | null
  >(null);
  const [period, setPeriod] = useTabState<Period | undefined>(
    "movements-period",
    undefined
  );
  const list = useListed<CashMovement>("treasury.movements", {
    input: daysOf(period),
    placeholder: "Açıklama, ad ya da makbuz no ara",
  });
  const state = useLoad(() => call<CashState>("treasury.state"), []);
  const drawer = useLoad(
    () =>
      call<Readonly<Record<string, { value: DrawerSettings }>>>(
        "core.settings.get",
        { keys: [SETTING.drawer] }
      ),
    []
  );
  const hasDrawer = (drawer.data?.[SETTING.drawer]?.value.host ?? "") !== "";
  const refresh = (): void => {
    list.reload();
    state.reload();
  };
  const add = {
    label: "Kasa giriş ve çıkış",
    isWrite: true,
    isNew: true,
    onClick: () => setDialog("entry"),
  };
  return (
    <>
      <ListPage
        {...frame}
        {...list.page}
        primaryAction={add}
        isFiltered={
          list.page.isFiltered === true ||
          Object.keys(daysOf(period)).length > 0
        }
        onClearFilter={() => {
          list.page.onClearFilter?.();
          setPeriod(undefined);
        }}
        actions={
          <div className="restaurant-actions">
            {hasDrawer && (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => setDialog("drawer")}
              >
                Çekmeceyi aç
              </WriteButton>
            )}
            <PeriodPicker value={period ?? EVERY_DAY} onChange={setPeriod} />
          </div>
        }
        empty={{
          title: "Henüz kasa hareketi yok.",
          description:
            "Ödemeler kendiliğinden yazılır. Gider, gelir ve kasaya konan parayı siz eklersiniz.",
          action: add,
        }}
      >
        {state.data !== null && <TabNote>{stateText(state.data)}</TabNote>}
        <DataTable<CashMovement>
          label="Kasa hareketleri"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          columns={readOnly("log", [
            {
              key: "at",
              label: "Tarih",
              render: ({ at }) => formatDateTime(at),
            },
            {
              key: "kind",
              label: "Hareket",
              isAlwaysVisible: true,
              render: ({ isTakenBack, kindLabel }) =>
                isTakenBack ? `${kindLabel} (geri alındı)` : kindLabel,
            },
            {
              // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
              key: "detail",
              isWrapped: true,
              label: "Açıklama",
              render: ({ detail }) => (detail === "" ? "–" : detail),
            },
            {
              key: "account",
              label: "Hesap",
              render: ({ accountName }) => accountName,
            },
            {
              key: "in",
              label: "Giren",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ amount }) => (amount > 0 ? moneyText(amount) : "–"),
            },
            {
              key: "out",
              label: "Çıkan",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ amount }) =>
                amount < 0 ? moneyText(0 - amount) : "–",
            },
            {
              key: "act",
              srLabel: "İşlemler",
              align: "end",
              isPrintHidden: true,
              render: (row) => {
                const name = `${row.kindLabel}, ${moneyText(Math.abs(row.amount))}`;
                return (
                  <div className="restaurant-actions">
                    {row.number !== null && (
                      <WriteButton
                        isWrite={false}
                        type="button"
                        size={UISize.SMALL}
                        variant={UIVariant.GHOST}
                        aria-label={`Makbuz: ${name}`}
                        onClick={() =>
                          printPaper({
                            output: OUTPUT.receipt,
                            record: row.id,
                          })
                        }
                      >
                        Makbuz
                      </WriteButton>
                    )}
                    {(row.canReverse || row.isCollection) && (
                      <WriteButton
                        type="button"
                        size={UISize.SMALL}
                        variant={UIVariant.GHOST}
                        aria-label={`Geri al: ${name}`}
                        onClick={() => setDialog(row)}
                      >
                        Geri al
                      </WriteButton>
                    )}
                  </div>
                );
              },
            },
          ])}
        />
      </ListPage>
      {dialog === "entry" && (
        <EntryDialog onClose={() => setDialog(null)} onDone={refresh} />
      )}
      {dialog === "drawer" && <DrawerDialog onClose={() => setDialog(null)} />}
      {dialog !== null && typeof dialog === "object" && (
        <ReasonDialog
          title="Hareketi geri al"
          description={`${dialog.kindLabel}, ${moneyText(dialog.amount)}. Karşı kaydı bugüne yazılır.`}
          submitLabel="Geri al"
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await call(
              dialog.isCollection
                ? "billing.collect.reverse"
                : "treasury.movement.reverse",
              { movement: dialog.id, reason }
            );
            toast.success("Hareket geri alındı.");
            setDialog(null);
            refresh();
          }}
        />
      )}
    </>
  );
};

export { MovementsTab };
