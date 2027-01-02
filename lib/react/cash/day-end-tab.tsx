import { formatDay } from "@handijitcom/app-kit";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { formatCashDifference } from "@handijitcom/domain-treasury/react";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import type {
  BusinessDayState,
  DayEndRow,
} from "@handijitcom/engine-restaurant";
import { ConfirmDialog, DataTable, UISize, UIVariant } from "@handijitcom/ui";
import { useState } from "react";
import type { ReactElement } from "react";

import { usePrintPaper } from "../devices";
import { moneyText, TabNote, timeText, useRun } from "../kit";
import type { Route } from "../routes";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";
import { readOnly } from "../parts/cells";

/** What was short or over; with a second till each one that differed is named, never added up. */
const differenceText = (tills: DayEndRow["tills"]): string => {
  const off = tills.filter(({ difference }) => difference !== 0);
  const [first] = off;
  if (first === undefined) return formatCashDifference(0);
  return tills.length === 1
    ? formatCashDifference(first.difference)
    : off
        .map(
          ({ difference, name }) =>
            `${name}: ${formatCashDifference(difference)}`
        )
        .join(", ");
};

/** Gün sonu: the open day's end, and the days closed before with their papers. */
const DayEndTab = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const { call } = useEngine();
  const printPaper = usePrintPaper();
  const navigation = useNavigation<Route>();
  const [asked, setAsked] = useState<DayEndRow | null>(null);
  const { run } = useRun();
  const list = useListed<DayEndRow>("treasury.session.list", {
    placeholder: "Tarih ara (22.12.2026)",
  });
  const day = useLoad(
    () => call<BusinessDayState>("core.businessDay.state"),
    []
  );
  const open = day.data?.open ?? null;
  const standing =
    open === null
      ? "Kapatılacak satış yok."
      : `Açık gün: ${formatDay(open.date)}.`;
  const reopen = async (row: DayEndRow): Promise<void> => {
    await run(
      "treasury.session.reopen",
      { day: row.id },
      { done: "Gün sonu geri alındı." }
    );
    setAsked(null);
    list.reload();
    day.reload();
  };
  return (
    <>
      <ListPage
        {...frame}
        {...list.page}
        primaryAction={{
          label: "Gün sonu yap",
          isWrite: true,
          onClick: () => navigation.navigate({ view: "day-end" }),
        }}
        empty={{
          title: "Henüz kapanmış gün yok.",
          description: `${standing} Günün sonunda kasayı sayıp günü kapatın; tutanağı burada saklanır.`,
        }}
      >
        {day.data !== null && <TabNote>{standing}</TabNote>}
        <DataTable<DayEndRow>
          label="Kapanan günler"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          columns={readOnly("final", [
            {
              key: "date",
              label: "Gün",
              isAlwaysVisible: true,
              render: ({ date }) => formatDay(date),
            },
            {
              key: "closed",
              label: "Kapanış",
              render: ({ closedAt }) => timeText(closedAt),
            },
            {
              key: "sales",
              label: "Satış",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ sales }) => moneyText(sales),
            },
            {
              key: "expected",
              label: "Kasada olması gereken",
              isMoney: true,
              render: ({ expected }) => moneyText(expected),
            },
            {
              key: "counted",
              label: "Sayılan",
              isMoney: true,
              render: ({ counted }) => moneyText(counted),
            },
            {
              key: "difference",
              label: "Fark",
              isNumeric: true,
              render: ({ tills }) => differenceText(tills),
            },
            {
              key: "note",
              isWrapped: true,
              label: "Not",
              render: ({ note }) => (note === "" ? "–" : note),
            },
            {
              key: "act",
              srLabel: "İşlemler",
              align: "end",
              isPrintHidden: true,
              render: (row) => {
                const { canReopen, date, id } = row;
                return (
                  <div className="restaurant-actions">
                    <WriteButton
                      isWrite={false}
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.GHOST}
                      aria-label={`Tutanağı yazdır: ${formatDay(date)}`}
                      onClick={() =>
                        printPaper({ output: OUTPUT.dayEnd, record: id })
                      }
                    >
                      Tutanak
                    </WriteButton>
                    {canReopen && (
                      <WriteButton
                        type="button"
                        size={UISize.SMALL}
                        variant={UIVariant.GHOST}
                        aria-label={`Geri al: ${formatDay(date)}`}
                        onClick={() => setAsked(row)}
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
      {asked !== null && (
        <ConfirmDialog
          isOpen
          variant="neutral"
          title={`${formatDay(asked.date)} gün sonu geri alınsın mı?`}
          description="Gün yeniden açılır, kasa sayımı ve yazılan fark geri alınır. Düzelttikten sonra gün sonunu yeniden yapın."
          confirmLabel="Geri al"
          onClose={() => setAsked(null)}
          onConfirm={() => reopen(asked)}
        />
      )}
    </>
  );
};

export { DayEndTab };
