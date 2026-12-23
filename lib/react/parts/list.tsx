import { ListPage } from "@handijitcom/app-kit/react";
import type { ListPageProps } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { LIST_COUNT_LIMIT } from "@handijitcom/engine-kit";
import { DataTable } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { countText, LIST_LIMIT } from "../kit";
import type { Page } from "../kit";

type AnyRow = { readonly id: string };
/** One tab of a list: which rows of the record it has. */
type ListTab = {
  readonly id: string;
  readonly label: string;
  readonly filters?: Readonly<Record<string, unknown>>;
  readonly empty: NonNullable<ListPageProps["empty"]>;
  /** What the tab says or reads its own way, when it lists another record. */
  readonly channel?: string;
  readonly noun?: string;
  readonly placeholder?: string;
};

/** A record's list by tabs, each counted, with one search box over the tab on screen. */
const TabbedList = <Row extends AnyRow>({
  title,
  channel,
  tabs,
  tab,
  onTab,
  noun,
  placeholder,
  columns,
  onOpen,
  panels = [],
  primaryAction,
  ...page
}: {
  readonly title: string;
  /** The record's channel (`staff.employee`). */
  readonly channel: string;
  readonly tabs: readonly ListTab[];
  /** The tab on screen; none is the first. */
  readonly tab: string | undefined;
  readonly onTab: (id: string) => void;
  /** What is counted under the table ("kişi"). */
  readonly noun: string;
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
  const list = useLoad(
    () =>
      call<Page<Row>>(`${current.channel ?? channel}:list`, {
        limit: LIST_LIMIT,
        filters: current.filters ?? {},
        ...(search === "" ? {} : { search, countLimit: LIST_COUNT_LIMIT }),
      }),
    [current.id, search]
  );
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
      footer={{ count: countText(list.data, current.noun ?? noun) }}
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
        columns={[...columns]}
      />
    </ListPage>
  );
};

export type { ListTab };
export { TabbedList };
