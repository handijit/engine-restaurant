import type { DataHost } from "@handijitcom/data/node";
import type { RestaurantProgramDefinition } from "@handijitcom/engine-restaurant";
import { RECORDS, SETTING } from "@handijitcom/engine-restaurant";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { RESTAURANT_MIGRATION_CHAIN } from "./chain";
import { createLiveProgram } from "./live-program";
import { catalogModule } from "./modules/catalog";
import { coreModule } from "./modules/core";
import { dashboardModule } from "./modules/dashboard";
import { floorModule } from "./modules/floor";
import { kitchenModule } from "./modules/kitchen";
import { ordersModule } from "./modules/orders";
import { sampleModule } from "./modules/sample";
import { shellModule } from "./modules/shell";
import { staffModule } from "./modules/staff";
import { transferModule } from "./modules/transfer";
import { installPresets } from "./presets";
import { ENGINE } from "./schema";
import { createWorld } from "./world";
import type { RestaurantWorld } from "./world";
import { createWriteLock } from "./write-lock";
import type { RowLocks } from "./write-lock";

type RestaurantDataHostOptions = {
  readonly program: RestaurantProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /** The sector's data part: its `paket_` tables, its operations and its sample. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: RestaurantWorld) => OperationTable;
    readonly sample?: SampleScript;
    /** The rows of its own tables that may not change any more. */
    readonly locks?: RowLocks;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

const NO_SAMPLE: SampleScript = () => undefined;

/** The data process's host of a program on the engine, over `data.sqlite`. */
const createRestaurantDataHost = ({
  program: definition,
  stylesheet,
  sector = {},
  now,
}: RestaurantDataHostOptions): DataHost => {
  // The modules and the words are read when asked: the kind is chosen while the file is open.
  const program = createLiveProgram(definition);
  return createEngineDataHost({
    engine: ENGINE,
    databaseFile: "data.sqlite",
    modules: RESTAURANT_MIGRATION_CHAIN,
    records: RECORDS,
    isModuleOn: program.isModuleOn,
    text: program.text,
    beforeWrite: (db) => createWriteLock(db, sector.locks ?? {}),
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      const world = createWorld(engine, {
        definition,
        program,
        stylesheet,
        sectorModules: sector.modules,
      });
      engine.context.transaction(() => {
        const kind = world.settings.read(SETTING.kind) as string | null;
        program.become(kind);
        // A program with a choice of kind gets its lists when the kind is chosen.
        if (definition.kinds.length === 0 || kind !== null)
          installPresets(world);
      });
      const operations = {
        ...coreModule(world),
        ...staffModule(world),
        ...kitchenModule(world),
        ...catalogModule(world),
        ...floorModule(world),
        ...ordersModule(world),
        ...shellModule(world, { sources: [], hasRecords: () => false }),
        ...dashboardModule(world),
        ...transferModule(world),
        ...sampleModule(world, sector.sample ?? NO_SAMPLE),
        ...sector.operations?.(world),
      };
      world.outputs.install();
      return operations;
    },
  });
};

export type { RestaurantDataHostOptions };
export { createRestaurantDataHost };
