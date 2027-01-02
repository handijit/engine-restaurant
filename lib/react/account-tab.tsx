import type { Period } from "@handijitcom/app-kit";
import {
  ListCount,
  useEngine,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import {
  StatementTable,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import { statementRowDetail } from "@handijitcom/domain-party";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import type { CashMovement } from "@handijitcom/engine-restaurant";
import {
  ConfirmDialog,
  DataTable,
  formatDate,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { dateCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";

import { HandDebtDialog } from "./charge";
import { usePrintPaper } from "./devices";
import { daysOf, moneyText, useRun } from "./kit";
import type { Route } from "./routes";
import { readOnly, useCellWrite } from "./parts/cells";

type Debt = {
  readonly movement: string;
  readonly label: string;
  readonly date: string;
  readonly open: number;
  readonly dueOn: string | null;
  readonly isOverdue: boolean;
};
/** An account as `party.account.state` answers it. */
type Account = {
  readonly balance: number;
  readonly dueDate: string | null;
  /** The part of the balance whose payment day is past. */
  readonly overdueAmount: number;
  readonly debts: readonly Debt[];
};
type StatementLine = {
  readonly id: string;
  readonly date: string;
  readonly document: string;
  readonly documentId: string;
  readonly label: string;
  readonly type?: string;
  readonly number: string;
  readonly description?: string;
  readonly debit: number;
  readonly credit: number;
  readonly balance: number;
};

/** Hesap dökümü: the open debts, and every movement with its paper. */
const AccountTab = ({
  account,
  contact,
  name,
  isSupplier,
  onChanged,
}: {
  readonly contact: string;
  readonly name: string;
  /** The columns read what was paid to them and what they billed. */
  readonly isSupplier: boolean;
  readonly account: Account;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, excel, print } = useEngine();
  const navigation = useNavigation<Route>();
  const printPaper = usePrintPaper();
  const [range, setRange] = useState<Period>();
  const days = daysOf(range);
  const write = useCellWrite();
  const [asked, setAsked] = useState<CashMovement | null>(null);
  /** The debt written by hand that is open. */
  const [debt, setDebt] = useState<string | null>(null);
  const statement = useLoad(
    () =>
      call<{ opening: number; rows: readonly StatementLine[] }>(
        "party.account.statement",
        { contact, ...days }
      ),
    // A payment changes the balance: the statement is read again with it.
    [contact, range, account]
  );
  const { run } = useRun();
  const payments = useMoreList<CashMovement>("treasury.movements", {
    contact,
    ...days,
  });
  const { reload } = payments;
  const read = useRef(account);
  // A payment changes the account: the payments are read again with it.
  useEffect(() => {
    if (read.current === account) return;
    read.current = account;
    reload();
  }, [account, reload]);
  const standing = (payments.data?.rows ?? []).filter(
    ({ isCollection }) => isCollection
  );
  const takeBack = async (movement: string): Promise<void> => {
    await run(
      "billing.collect.reverse",
      { movement },
      { done: "Ödeme geri alındı." }
    );
    setAsked(null);
    onChanged();
  };
  const paper = {
    output: OUTPUT.accountStatement,
    record: contact,
    params: days,
  };
  const openerOf = ({
    document,
    documentId,
  }: StatementLine): (() => void | Promise<void>) | undefined => {
    switch (document) {
      case "order":
      case "invoice":
        return () => navigation.navigate({ view: document, id: documentId });
      case "collection":
      case "payment":
        return () => printPaper({ output: OUTPUT.receipt, record: documentId });
      case "charge":
        return () => setDebt(documentId);
      default:
        return undefined;
    }
  };
  return (
    <>
      {account.debts.length > 0 && (
        <TableCard title="Açık borçlar">
          <DataTable<Debt>
            label="Açık borçlar"
            rows={[...account.debts]}
            getRowKey={({ movement }) => movement}
            columns={readOnly("computed", [
              {
                key: "date",
                label: "Tarih",
                render: ({ date }) => formatDate(date),
              },
              {
                key: "label",
                isWrapped: true,
                label: "Belge",
                isAlwaysVisible: true,
                render: ({ label }) => label,
              },
              {
                key: "due",
                label: "Ödeme tarihi",
                isAlwaysVisible: true,
                render: ({ dueOn, isOverdue }) =>
                  dueOn === null
                    ? "–"
                    : `${formatDate(dueOn)}${isOverdue ? " (geçti)" : ""}`,
                // Blank leaves it without a day.
                edit: dateCell({
                  min: today(),
                  value: ({ dueOn }) => dueOn,
                  onSave: ({ movement }, dueOn) =>
                    write("party.account.due", { movement, dueOn }, onChanged),
                }),
              },
              {
                key: "open",
                label: "Kalan",
                isMoney: true,
                isAlwaysVisible: true,
                render: ({ open }) => moneyText(open),
              },
            ])}
          />
        </TableCard>
      )}
      <StatementTable
        rows={(statement.data?.rows ?? []).map((line) => {
          const onOpen = openerOf(line);
          const { description, no, type } = statementRowDetail(line);
          return {
            id: line.id,
            date: line.date,
            debit: line.debit,
            credit: line.credit,
            balance: line.balance,
            type,
            description,
            document: {
              label: no,
              ...(onOpen === undefined ? {} : { onOpen }),
            },
          };
        })}
        opening={statement.data?.opening ?? 0}
        isSupplier={isSupplier}
        range={range}
        onRangeChange={setRange}
        onPrint={() => print(paper)}
        onExport={() => excel(paper)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText={
          Object.keys(days).length === 0
            ? "Henüz hareket yok."
            : "Bu tarihler arasında hareket yok."
        }
      />
      {standing.length > 0 && (
        <TableCard title="Ödemeler" footer={<ListCount list={payments} />}>
          <DataTable<CashMovement>
            label="Ödemeler"
            rows={standing}
            getRowKey={({ id }) => id}
            columns={readOnly("log", [
              {
                key: "date",
                label: "Tarih",
                render: ({ date }) => formatDate(date),
              },
              {
                key: "number",
                label: "Makbuz",
                isAlwaysVisible: true,
                render: ({ number }) => number ?? "–",
              },
              {
                key: "account",
                isWrapped: true,
                label: "Hesap",
                render: ({ accountName }) => accountName,
              },
              {
                key: "amount",
                label: "Tutar",
                isMoney: true,
                isAlwaysVisible: true,
                render: ({ amount }) => moneyText(Math.abs(amount)),
              },
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end",
                isPrintHidden: true,
                render: (row) => (
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    aria-label={`Geri al: ${row.number ?? moneyText(Math.abs(row.amount))}`}
                    onClick={() => setAsked(row)}
                  >
                    Geri al
                  </WriteButton>
                ),
              },
            ])}
          />
        </TableCard>
      )}
      {debt !== null && (
        <HandDebtDialog
          contact={{ id: contact, name }}
          debt={debt}
          onClose={() => setDebt(null)}
          onDone={() => {
            setDebt(null);
            onChanged();
          }}
        />
      )}
      {asked !== null && (
        <ConfirmDialog
          isOpen
          variant="neutral"
          title="Ödeme geri alınsın mı?"
          description={`${formatDate(asked.date)}, ${moneyText(Math.abs(asked.amount))}. Kapattığı borç yeniden açılır; karşı kaydı bugüne yazılır.`}
          confirmLabel="Geri al"
          onClose={() => setAsked(null)}
          onConfirm={() => takeBack(asked.id)}
        />
      )}
    </>
  );
};

export type { Account };
export { AccountTab };
