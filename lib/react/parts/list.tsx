import { ListPage } from "@handijitcom/app-kit/react";
import type { ListPageProps } from "@handijitcom/app-kit/react";
import {
  ListCount,
  useEngine,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import { LIST_COUNT_LIMIT } from "@handijitcom/engine-kit";
import { DataTable } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { CellRow } from "@handijitcom/app-kit/records";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import type { Page } from "../kit";
import { useRecordColumns } from "./cells";

/** One tab of a list: which rows of the record it has. */
type ListTab = {
  readonly id: string;
  readonly label: string;
  readonly filters?: Readonly<Record<string, unknown>>;
  readonly empty: NonNullable<ListPageProps["empty"]>;
  /** What the tab says or reads its own way, when it lists another record. */
  readonly channel?: string;
  readonly record?: string;
  readonly placeholder?: string;
};

/** A record's list by tabs, each counted, with one search box over the tab on screen. */
const TabbedList = <Row extends CellRow>({
  title,
  record,
  channel,
  tabs,
  tab,
  onTab,
  placeholder,
  columns,
  onOpen,
  panels = [],
  primaryAction,
  ...page
}: {
  readonly title: string;
  /** The record: its definition's id. */
  readonly record: string;
  /** The record's channel (`staff.employee`). */
  readonly channel: string;
  readonly tabs: readonly ListTab[];
  /** The tab on screen; none is the first. */
  readonly tab: string | undefined;
  readonly onTab: (id: string) => void;
  readonly placeholder: string;
  readonly columns: readonly DataTableColumn<Row>[];
  readonly onOpen: (row: Row) => void;
  readonly testId: string;
  /** The tabs that are a small list of their own, after the record's. */
  readonly panels?: readonly {
    readonly id: string;
    readonly label: string;
    readonly content: ReactNode;
  }[];
} & Pick<ListPageProps, "moreActions" | "primaryAction">): ReactElement => {
  const { call } = useEngine();
  const [search, setSearch] = useState("");
  const panel = panels.find(({ id }) => id === tab);
  const current = tabs.find(({ id }) => id === tab) ?? (tabs[0] as ListTab);
  const counts = useLoad(
    async () =>
      Object.fromEntries(
        await Promise.all(
          tabs.map(async ({ id, channel: own, filters = {} }) => [
            id,
            (
              await call<Page<Row>>(`${own ?? channel}:list`, {
                limit: 1,
                filters,
              })
            ).total,
          ])
        )
      ) as Readonly<Record<string, number>>,
    [channel]
  );
  const list = useMoreList<Row>(`${current.channel ?? channel}:list`, {
    filters: current.filters ?? {},
    ...(search === "" ? {} : { search, countLimit: LIST_COUNT_LIMIT }),
  });
  const shown = useRecordColumns<Row>({
    record: current.record ?? record,
    columns,
    onOpen,
    onChanged: () => {
      list.reload();
      counts.reload();
    },
  });
  return (
    <ListPage
      {...page}
      {...(panel !== undefined
        ? { panel: panel.content }
        : primaryAction === undefined
          ? {}
          : { primaryAction })}
      title={title}
      tabs={{
        items: [
          ...tabs.map(({ id, label }) => ({
            id,
            label,
            count: counts.data?.[id] ?? null,
          })),
          ...panels.map(({ id, label }) => ({ id, label })),
        ],
        activeId: panel?.id ?? current.id,
        onChange: (id) => {
          setSearch("");
          onTab(id);
        },
      }}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: current.placeholder ?? placeholder,
      }}
      footer={{ count: <ListCount list={list} /> }}
      isLoading={list.isLoading && list.data === null}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.data?.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={current.empty}
    >
      <DataTable<Row>
        label={title}
        rows={list.data?.rows ?? []}
        getRowKey={(row) => row.id}
        onRowActivate={onOpen}
        columns={shown}
      />
    </ListPage>
  );
};

export type { ListTab };
export { TabbedList };
