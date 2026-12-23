import type { TableShape } from "@handijitcom/engine-restaurant";
import type { CSSProperties, ReactElement, ReactNode } from "react";

type PlanTable = {
  readonly id: string;
  readonly version: number;
  readonly hallId: string;
  readonly name: string;
  readonly capacity: number;
  readonly shape: TableShape;
  readonly x: number;
  readonly y: number;
};
type Plan = {
  readonly columns: number;
  readonly halls: readonly {
    readonly id: string;
    readonly version: number;
    readonly name: string;
  }[];
  readonly tables: readonly PlanTable[];
};
type Square = { readonly x: number; readonly y: number };

const placeOf = ({ x, y }: Square): CSSProperties =>
  ({
    "--restaurant-x": String(x + 1),
    "--restaurant-y": String(y + 1),
  }) as CSSProperties;

/** A hall as it stands: its tables on their squares; with `onSquare` the empty ones can be chosen. */
const FloorPlan = ({
  label,
  columns,
  tables,
  selected,
  onTable,
  onSquare,
  detail = ({ capacity }) => `${String(capacity)} kişi`,
}: {
  readonly label: string;
  readonly columns: number;
  readonly tables: readonly PlanTable[];
  readonly selected?: string | null;
  readonly onTable: (table: PlanTable) => void;
  readonly onSquare?: (square: Square) => void;
  /** What stands under a table's name. */
  readonly detail?: (table: PlanTable) => ReactNode;
}): ReactElement => {
  const taken = new Set(tables.map(({ x, y }) => `${String(x)}:${String(y)}`));
  // While tables are moved two empty rows stand under the last one.
  const rows = Math.max(0, ...tables.map(({ y }) => y + 1)) + 2;
  const empty =
    onSquare === undefined
      ? []
      : Array.from({ length: rows * columns }, (_, square) => ({
          x: square % columns,
          y: Math.floor(square / columns),
        })).filter(({ x, y }) => !taken.has(`${String(x)}:${String(y)}`));
  return (
    <div className="restaurant-plan-frame">
      <div className="restaurant-plan" role="group" aria-label={label}>
        {tables.map((table) => (
          <button
            key={table.id}
            type="button"
            className="restaurant-table"
            data-shape={table.shape}
            style={placeOf(table)}
            {...(selected === undefined
              ? {}
              : { "aria-pressed": selected === table.id })}
            onClick={() => onTable(table)}
          >
            <strong>{table.name}</strong>
            <span>{detail(table)}</span>
          </button>
        ))}
        {empty.map((square) => (
          <button
            key={`${String(square.x)}:${String(square.y)}`}
            type="button"
            className="restaurant-square"
            style={placeOf(square)}
            aria-label={`Boş yer: ${String(square.y + 1)}. sıra, ${String(square.x + 1)}. yer`}
            onClick={() => onSquare?.(square)}
          />
        ))}
      </div>
    </div>
  );
};

export type { Plan, PlanTable };
export { FloorPlan };
