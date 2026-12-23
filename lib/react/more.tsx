import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { Button, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { countText, LIST_LIMIT } from "./kit";
import type { Page } from "./kit";

type Call = ReturnType<typeof useEngine>["call"];
type Input = Readonly<Record<string, unknown>>;
/** A record's list names the next page by a cursor; an operation's is asked by its offset. */
type Answer<Row> = Page<Row> & { readonly nextCursor?: string | null };
type MoreList<Row> = {
  readonly data: Page<Row> | null;
  readonly error: string | null;
  readonly isLoading: boolean;
  readonly reload: () => void;
  /** Reads one page more; absent once every row is on screen. */
  readonly more?: () => void;
};

/** A list's rows from the first on, page by page, until there are `most` of them. */
const readPages = async <Row,>(
  call: Call,
  channel: string,
  input: Input,
  most = Number.POSITIVE_INFINITY
): Promise<Page<Row> & { readonly hasMore: boolean }> => {
  const rows: Row[] = [];
  let place: Input = {};
  for (;;) {
    const page: Answer<Row> = await call(channel, {
      ...input,
      ...place,
      limit: LIST_LIMIT,
    });
    rows.push(...page.rows);
    const hasMore =
      page.rows.length > 0 &&
      (page.nextCursor === undefined
        ? rows.length < page.total
        : page.nextCursor !== null);
    if (!hasMore || rows.length >= most) return { ...page, rows, hasMore };
    place =
      page.nextCursor === undefined
        ? { offset: rows.length }
        : { cursor: page.nextCursor };
  }
};

/** Every row of a list: for a choice or an act over all of them, never for a table. */
const readAll = async <Row,>(
  call: Call,
  channel: string,
  input: Input = {}
): Promise<readonly Row[]> => (await readPages<Row>(call, channel, input)).rows;

/** A list that starts with its first page and grows as asked; another question starts over. */
const useMoreList = <Row,>(
  channel: string,
  input: Input,
  keys: readonly unknown[] = []
): MoreList<Row> => {
  const { call } = useEngine();
  const question = JSON.stringify([channel, input]);
  const [asked, setAsked] = useState({ question, most: LIST_LIMIT });
  const most = asked.question === question ? asked.most : LIST_LIMIT;
  const { data, error, isLoading, reload } = useLoad(
    () => readPages<Row>(call, channel, input, most),
    [question, most, ...keys]
  );
  return {
    data,
    error,
    isLoading,
    reload,
    ...(data?.hasMore === true
      ? { more: () => setAsked({ question, most: most + LIST_LIMIT }) }
      : {}),
  };
};

/** The count under a list, and the way to its further rows. */
const ListCount = ({
  list: { data, isLoading, more },
  noun,
}: {
  readonly list: MoreList<unknown>;
  readonly noun: string;
}): ReactElement => (
  <>
    {countText(data, noun)}
    {more !== undefined && (
      <>
        {" "}
        <Button
          type="button"
          size={UISize.SMALL}
          variant={UIVariant.GHOST}
          disabled={isLoading}
          onClick={more}
        >
          Daha fazla göster
        </Button>
      </>
    )}
  </>
);

export type { MoreList };
export { ListCount, readAll, useMoreList };
