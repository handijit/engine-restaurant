import type { PlanTable } from "@handijitcom/engine-restaurant";
import type { StatusTone } from "@handijitcom/ui";
import type { CSSProperties, ReactElement, ReactNode } from "react";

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
  isBusy = false,
  detail = ({ capacity }) => `${String(capacity)} kişi`,
  toneOf,
}: {
  readonly label: string;
  readonly columns: number;
  readonly tables: readonly PlanTable[];
  readonly selected?: string | null;
  readonly onTable: (table: PlanTable) => void;
  readonly onSquare?: (square: Square) => Promise<void>;
  /** While a table goes to the square chosen for it. */
  readonly isBusy?: boolean;
  /** What stands under a table's name. */
  readonly detail?: (table: PlanTable) => ReactNode;
  /** The colour a table is shown in (`ux/restaurant.md` section 3). */
  readonly toneOf?: (table: PlanTable) => StatusTone;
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
      <div
        className="restaurant-plan"
        role="group"
        aria-label={label}
        aria-busy={isBusy}
      >
        {tables.map((table) => (
          <button
            key={table.id}
            type="button"
            className="restaurant-table"
            data-shape={table.shape}
            data-tone={toneOf?.(table)}
            data-reserved={table.reserved !== null}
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
            disabled={isBusy}
            aria-label={`Boş yer: ${String(square.y + 1)}. sıra, ${String(square.x + 1)}. yer`}
            // eslint-disable-next-line handijit/no-dropped-press -- the plan is pale and takes no other square until the table stands there
            onClick={() => void onSquare?.(square)}
          />
        ))}
      </div>
    </div>
  );
};

export { FloorPlan };
