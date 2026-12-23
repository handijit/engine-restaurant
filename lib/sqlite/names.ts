import { uniqueKey } from "@handijitcom/data";
import type { DataContext, SqlValue } from "@handijitcom/data/sqlite";
import { restaurantError } from "@handijitcom/engine-restaurant";
import { sortKeyTr } from "@handijitcom/tr";

/** Whether another live row of the table passes `where`. */
const isTaken = (
  { db }: Pick<DataContext, "db">,
  table: string,
  where: string,
  params: readonly SqlValue[],
  id: string | undefined
): boolean =>
  db
    .prepare(
      `SELECT 1 FROM ${table} WHERE ${where} AND id <> ? AND deleted_at IS NULL LIMIT 1`
    )
    .get(...params, id ?? "") !== undefined;

/** A name's key, refused in a sentence when another live row of the table has it. */
const freeKey = (
  data: Pick<DataContext, "db">,
  table: string,
  name: string,
  id: string | undefined,
  {
    column = "name_key",
    field = "name",
    message = "Bu ad listede var.",
    where,
  }: {
    readonly column?: string;
    readonly field?: string;
    readonly message?: string;
    /** Where the name must be free; default the whole table. */
    readonly where?: { readonly sql: string; readonly params: SqlValue[] };
  } = {}
): string => {
  const key = uniqueKey(name);
  if (
    isTaken(
      data,
      table,
      where === undefined ? `${column} = ?` : `${column} = ? AND ${where.sql}`,
      [key, ...(where?.params ?? [])],
      id
    )
  )
    throw restaurantError("CONFLICT", message, field);
  return key;
};

/** The rows of a field, refused when two of them have one name. */
const distinct = <Row>(
  rows: readonly Row[],
  nameOf: (row: Row) => string,
  field: string
): readonly Row[] => {
  const seen = new Set<string>();
  for (const row of rows) {
    const key = uniqueKey(nameOf(row));
    if (seen.has(key))
      throw restaurantError(
        "INVALID",
        `“${nameOf(row)}” iki kez yazılmış.`,
        field
      );
    seen.add(key);
  }
  return rows;
};

/** A name's order with its numbers as numbers: Masa 2 before Masa 10. */
const placeSort = (name: string): string =>
  sortKeyTr(name.replaceAll(/\d+/g, (digits) => digits.padStart(6, "0")));

export { distinct, freeKey, isTaken, placeSort };
