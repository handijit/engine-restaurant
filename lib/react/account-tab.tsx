import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  StatementTable,
  TableCard,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { StatementRange } from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import { DataTable, formatDate } from "@handijitcom/ui";
import { dateCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { usePrintPaper } from "./devices";
import { moneyText } from "./kit";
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
  readonly debit: number;
  readonly credit: number;
  readonly balance: number;
};

/** Hesap dökümü: the open debts, and every movement with its paper. */
const AccountTab = ({
  account,
  contact,
  onChanged,
}: {
  readonly contact: string;
  readonly account: Account;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, excel, print } = useEngine();
  const navigation = useNavigation<Route>();
  const printPaper = usePrintPaper();
  const [range, setRange] = useState<StatementRange>(() => ({
    from: `${today().slice(0, 4)}-01-01`,
    to: today(),
  }));
  const write = useCellWrite();
  const statement = useLoad(
    () =>
      call<{ opening: number; rows: readonly StatementLine[] }>(
        "party.account.statement",
        { contact, ...range }
      ),
    // A payment changes the balance: the statement is read again with it.
    [contact, range, account]
  );
  const paper = {
    output: OUTPUT.accountStatement,
    record: contact,
    params: { ...range },
  };
  const openerOf = ({
    document,
    documentId,
  }: StatementLine): (() => void) | undefined => {
    switch (document) {
      case "order":
      case "invoice":
        return () => navigation.navigate({ view: document, id: documentId });
      case "collection":
      case "payment":
        return () =>
          void printPaper({ output: OUTPUT.receipt, record: documentId });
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
          return {
            id: line.id,
            date: line.date,
            debit: line.debit,
            credit: line.credit,
            balance: line.balance,
            document: {
              label: line.label,
              ...(onOpen === undefined ? {} : { onOpen }),
            },
          };
        })}
        opening={statement.data?.opening ?? 0}
        range={range}
        onRangeChange={setRange}
        onPrint={() => void print(paper)}
        onExport={() => void excel(paper)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText="Bu tarihler arasında hareket yok."
      />
    </>
  );
};

export type { Account };
export { AccountTab };
