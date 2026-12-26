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
import { DataTable, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { usePrintPaper } from "../devices";
import { moneyText, timeText } from "../kit";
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
  const list = useListed<DayEndRow>("treasury.session.list", {
    placeholder: "Tarih ara (22.12.2026)",
  });
  const day = useLoad(
    () => call<BusinessDayState>("core.businessDay.state"),
    []
  );
  const open = day.data?.open ?? null;
  return (
    <ListPage
      {...frame}
      {...list.page}
      {...(day.data === null
        ? {}
        : {
            subtitle:
              open === null
                ? "Açık gün yok; yeni gün ilk satışla açılır."
                : `Açık gün: ${formatDay(open.date)}`,
          })}
      primaryAction={{
        label: "Gün sonu yap",
        isWrite: true,
        onClick: () => navigation.navigate({ view: "day-end" }),
      }}
      empty={{
        title: "Henüz kapanmış gün yok.",
        description:
          "Günün sonunda kasayı sayıp günü kapatın; tutanağı burada saklanır.",
      }}
    >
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
            label: "Not",
            render: ({ note }) => (note === "" ? "–" : note),
          },
          {
            key: "act",
            srLabel: "İşlemler",
            align: "end",
            isPrintHidden: true,
            render: ({ date, id }) => (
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
            ),
          },
        ])}
      />
    </ListPage>
  );
};

export { DayEndTab };
