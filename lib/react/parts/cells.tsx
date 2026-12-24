import {
  sayError,
  useEngine,
  useProgramRecordCells,
} from "@handijitcom/app-kit/program-react";
import type {
  AnyRecordDefinition,
  CellRow,
} from "@handijitcom/app-kit/records";
import { RecordLink } from "@handijitcom/ui";
import type { DataTableCellEdit, DataTableColumn } from "@handijitcom/ui";

/** Edited only in the rows `canEdit` answers for; in the others the cell is read. */
const editIn = <Row,>(
  { draw }: DataTableCellEdit<Row>,
  canEdit: (row: Row) => boolean
): DataTableCellEdit<Row> => ({
  draw: (slot) => (canEdit(slot.row) ? draw(slot) : slot.render(slot.row)),
});

/**
 * The columns of a list of records: one whose `key` is a field of the record is edited in its
 * cells as the record's form writes it, the record's name opens it. A column that gives its own
 * `edit` or `readOnly` keeps it, as in app-kit's `RecordListSettings`.
 */
const useRecordColumns = <Row extends CellRow>({
  record,
  columns,
  name,
  canEdit = () => true,
  canWrite = true,
  onOpen,
  onChanged,
}: {
  readonly record: string;
  readonly columns: readonly DataTableColumn<Row>[];
  /** The column that opens the record; the definition's title by default. */
  readonly name?: string;
  /** The cells of a row that are open; every one the definition opens by default. */
  readonly canEdit?: (row: Row, key: string) => boolean;
  readonly canWrite?: boolean;
  readonly onOpen: (row: Row) => void;
  readonly onChanged: () => void;
}): DataTableColumn<Row>[] => {
  const { title } = useEngine().recordOf(record) as AnyRecordDefinition;
  const cells = useProgramRecordCells<Row>(record, { canWrite, onChanged });
  return columns.map((column) => {
    const { key, render } = column;
    if (key === (name ?? title))
      return {
        ...column,
        readOnly: "page",
        render: (row, index) => (
          <RecordLink onOpen={() => onOpen(row)}>
            {render?.(row, index)}
          </RecordLink>
        ),
      };
    if (column.edit !== undefined || column.readOnly !== undefined)
      return column;
    const cell = cells(key);
    return cell.edit === undefined
      ? { ...column, ...cell }
      : { ...column, edit: editIn(cell.edit, (row) => canEdit(row, key)) };
  });
};

/** Why nobody types in the columns that do not say it themselves; a column of buttons says nothing. */
const readOnly = <Row,>(
  reason: NonNullable<DataTableColumn<Row>["readOnly"]>,
  columns: readonly DataTableColumn<Row>[]
): DataTableColumn<Row>[] =>
  columns.map((column) =>
    column.edit === undefined && column.label !== undefined
      ? { readOnly: reason, ...column }
      : column
  );

/** Saves what a cell holds by an operation; a refusal is said under the cell. */
const useCellWrite = (): ((
  channel: string,
  input: unknown,
  onDone: () => void
) => Promise<string | null>) => {
  const { call } = useEngine();
  return async (channel, input, onDone) => {
    try {
      await call(channel, input);
      onDone();
      return null;
    } catch (cause) {
      return sayError(cause);
    }
  };
};

export { editIn, readOnly, useCellWrite, useRecordColumns };
