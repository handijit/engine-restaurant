import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  StatementTable,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { StatementRange } from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import {
  DataTable,
  DateField,
  Field,
  FormGridItem,
  formatDate,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "./action-dialog";
import { usePrintPaper } from "./devices";
import { moneyText } from "./kit";
import type { Route } from "./routes";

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
  readonly overdue: number;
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

/** Ödeme tarihi: when an open debt is to be paid; blank leaves it without a day. */
const DueDialog = ({
  debt,
  onClose,
  onDone,
}: {
  readonly debt: Debt;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [dueOn, setDueOn] = useState(debt.dueOn ?? "");
  return (
    <ActionDialog
      title={`Ödeme tarihi · ${debt.label}`}
      submitLabel="Kaydet"
      isDirty={dueOn !== (debt.dueOn ?? "")}
      fields={["dueOn"]}
      onClose={onClose}
      onSubmit={async () => {
        await call("party.account.due", {
          movement: debt.movement,
          dueOn: dueOn === "" ? null : dueOn,
        });
        toast.success("Ödeme tarihi kaydedildi.");
        onDone();
      }}
    >
      {(problem) => (
        <FormGridItem span={12}>
          <Field label="Ödeme tarihi" error={problem("dueOn")}>
            {(control) => (
              <DateField
                {...control}
                min={today()}
                value={dueOn}
                onChange={(event) => setDueOn(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      )}
    </ActionDialog>
  );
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
  const [due, setDue] = useState<Debt | null>(null);
  const statement = useLoad(
    () =>
      call<{ rows: readonly StatementLine[] }>("party.account.statement", {
        contact,
        ...range,
      }),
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
            columns={[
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
              },
              {
                key: "open",
                label: "Kalan",
                isMoney: true,
                isAlwaysVisible: true,
                render: ({ open }) => moneyText(open),
              },
              {
                key: "change",
                srLabel: "Ödeme tarihini değiştir",
                align: "end",
                render: (row) => (
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    aria-label={`Ödeme tarihini değiştir: ${row.label}`}
                    onClick={() => setDue(row)}
                  >
                    Tarih
                  </WriteButton>
                ),
              },
            ]}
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
        range={range}
        onRangeChange={setRange}
        onPrint={() => void print(paper)}
        onExport={() => void excel(paper)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText="Bu tarihler arasında hareket yok."
      />
      {due !== null && (
        <DueDialog debt={due} onClose={() => setDue(null)} onDone={onChanged} />
      )}
    </>
  );
};

export type { Account };
export { AccountTab };
