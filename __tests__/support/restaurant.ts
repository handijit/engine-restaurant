// An open file of the engine for a scenario, set up as the first start leaves it.
import type { RestaurantWorld } from "@handijitcom/engine-restaurant/sqlite";
import { createTestWorld } from "@handijitcom/engine-restaurant/testing";
import type {
  TestWorld,
  TestWorldOptions,
} from "@handijitcom/engine-restaurant/testing";
import { onTestFinished } from "vitest";

type Listed<Row> = { readonly rows: readonly Row[]; readonly total: number };
type AnyRow = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
};

type Venue = TestWorld & {
  /** The open file's services. */
  readonly engine: () => RestaurantWorld;
  readonly rows: <Row = AnyRow>(
    record: string,
    input?: Readonly<Record<string, unknown>>
  ) => readonly Row[];
  readonly save: <Row = AnyRow>(
    record: string,
    values: Readonly<Record<string, unknown>>,
    row?: AnyRow
  ) => Row;
  /** The reason of a kind the list has first. */
  readonly reason: (kind: string, label?: string) => string;
  /** Sets the clock, `2026-12-22T19:30` in Istanbul. */
  readonly at: (wall: string) => void;
};

/** A place of a kind; null leaves the first start undone. */
const openVenue = ({
  kind = "restaurant",
  at = "2026-12-22T12:00",
  ...options
}: Omit<TestWorldOptions, "now"> & {
  readonly kind?: string | null;
  readonly at?: string;
} = {}): Venue => {
  let engine: RestaurantWorld | undefined;
  const instant = (wall: string): number => Date.parse(`${wall}:00+03:00`);
  let now = instant(at);
  const world = createTestWorld({
    ...options,
    now: () => now,
    sector: {
      ...options.sector,
      operations: (opened) => {
        engine = opened;
        return options.sector?.operations?.(opened) ?? {};
      },
    },
  });
  onTestFinished(world.close);
  if (kind !== null) world.call("core.preset.apply", { kind });
  const rows: Venue["rows"] = (record, input = {}) =>
    world.call<Listed<never>>(`${record}:list`, { limit: 200, ...input }).rows;
  return {
    ...world,
    engine: () => engine as RestaurantWorld,
    rows,
    save: (record, values, row) =>
      world.call(`${record}:save`, {
        ...(row === undefined ? {} : { id: row.id, version: row.version }),
        ...values,
      }),
    reason: (wanted, label) =>
      (
        rows("core.reason", { filters: { kind: [wanted] } }).find(
          (row) => label === undefined || row["label"] === label
        ) as AnyRow
      ).id,
    at: (wall) => {
      now = instant(wall);
    },
  };
};

export type { AnyRow, Venue };
export { openVenue };
