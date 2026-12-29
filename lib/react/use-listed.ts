import {
  ListCount,
  useEngine,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import { useTabState } from "@handijitcom/app-kit/react";
import type { ListPageProps } from "@handijitcom/app-kit/react";
import { createElement, Fragment } from "react";

import { moneyText } from "./kit";
import { useSettled } from "./use-settled";

/** What a page of tabs gives the list on its open tab. */
type Frame = Pick<ListPageProps, "tabs" | "testId" | "title">;

type Listed<Row> = {
  readonly rows: readonly Row[];
  readonly reload: () => void;
  /** The search, the count and the state of the list, as `ListPage` takes them. */
  readonly page: Required<Pick<ListPageProps, "footer" | "search">> &
    Pick<
      ListPageProps,
      | "error"
      | "isEmpty"
      | "isFiltered"
      | "isLoading"
      | "onClearFilter"
      | "onRetry"
    >;
};

/** The rows of a list's channel, searched as the user types. */
const useListed = <Row>(
  channel: string,
  {
    input = {},
    placeholder,
    totals,
  }: {
    readonly input?: Readonly<Record<string, unknown>>;
    readonly placeholder: string;
    /** The channel that says what all the rows of the same question come to. */
    readonly totals?: string;
  }
): Listed<Row> => {
  const { call } = useEngine();
  const [search, setSearch] = useTabState(channel, "");
  const settled = useSettled(search.trim());
  const asked = { ...input, ...(settled === "" ? {} : { search: settled }) };
  const load = useMoreList<Row>(channel, asked);
  const sum = useLoad(
    async () =>
      totals === undefined
        ? null
        : (await call<{ readonly sum: number }>(totals, asked)).sum,
    [totals, JSON.stringify(asked)]
  );
  return {
    rows: load.data?.rows ?? [],
    reload: () => {
      load.reload();
      sum.reload();
    },
    page: {
      search: { value: search, onChange: setSearch, placeholder },
      footer: {
        count: createElement(
          Fragment,
          null,
          createElement(ListCount, { list: load }),
          sum.data === null ? "" : ` · Toplam ${moneyText(sum.data)}`
        ),
      },
      isLoading: load.isLoading && load.data === null,
      error: load.error,
      onRetry: load.reload,
      isEmpty: load.data?.rows.length === 0,
      isFiltered: search !== "",
      onClearFilter: () => setSearch(""),
    },
  };
};

export type { Frame };
export { useListed };
