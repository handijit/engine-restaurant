import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { ListPageProps } from "@handijitcom/app-kit/react";
import { useState } from "react";

import { countText, LIST_LIMIT } from "./kit";
import type { Page } from "./kit";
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
    noun,
    placeholder,
  }: {
    readonly input?: Readonly<Record<string, unknown>>;
    /** What is counted under the table ("müşteri"). */
    readonly noun: string;
    readonly placeholder: string;
  }
): Listed<Row> => {
  const { call } = useEngine();
  const [search, setSearch] = useState("");
  const settled = useSettled(search.trim());
  const load = useLoad(
    () =>
      call<Page<Row>>(channel, {
        ...input,
        ...(settled === "" ? {} : { search: settled }),
        limit: LIST_LIMIT,
      }),
    [channel, settled, JSON.stringify(input)]
  );
  return {
    rows: load.data?.rows ?? [],
    reload: load.reload,
    page: {
      search: { value: search, onChange: setSearch, placeholder },
      footer: { count: countText(load.data, noun) },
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
