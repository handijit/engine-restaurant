import type { DataHost } from "@handijitcom/data/node";
import type { RestaurantProgramDefinition } from "@handijitcom/engine-restaurant";
import { RECORDS, SETTING } from "@handijitcom/engine-restaurant";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
} from "@handijitcom/engine-kit/sqlite";

import { FOLLOWED_SETTING } from "./card-follow";
import { RESTAURANT_MIGRATION_CHAIN } from "./chain";
import { createLiveProgram } from "./live-program";
import { createAccounts } from "./account";
import { billingModule } from "./modules/billing";
import { catalogModule } from "./modules/catalog";
import { coreModule } from "./modules/core";
import { dashboardModule } from "./modules/dashboard";
import { deliveryModule } from "./modules/delivery";
import { floorModule } from "./modules/floor";
import { inventoryModule } from "./modules/inventory";
import { kitchenModule } from "./modules/kitchen";
import { loyaltyModule } from "./modules/loyalty";
import { ordersModule } from "./modules/orders";
import { partyModule } from "./modules/party";
import { pricingModule } from "./modules/pricing";
import { recipesModule } from "./modules/recipes";
import { reservationsModule } from "./modules/reservations";
import { sampleModule } from "./modules/sample";
import type { RestaurantSampleScript } from "./modules/sample";
import { RESTAURANT_SAMPLE } from "./sample/script";
import { shellModule } from "./modules/shell";
import { staffModule } from "./modules/staff";
import { transferModule } from "./modules/transfer";
import { treasuryModule } from "./modules/treasury";
import { registerDeliveryPapers } from "./delivery-papers";
import { registerMenuPapers } from "./menu-papers";
import { registerStockPapers } from "./stock-papers";
import { registerOutputs } from "./outputs";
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
  /** The sector's data part: its tables, its operations and a sample of its own. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: RestaurantWorld) => OperationTable;
    readonly sample?: RestaurantSampleScript;
    /** The rows of its own tables that may not change any more. */
    readonly locks?: RowLocks;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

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
        world.services.invoices.ensureSeries();
        world.goods.installSeries();
        // The depot every place has from the start.
        world.stockroom.main();
        const kind = world.settings.read(SETTING.kind) as string | null;
        program.become(kind);
        // A program with a choice of kind gets its lists when the kind is chosen.
        if (definition.kinds.length === 0 || kind !== null)
          installPresets(world);
      });
      const accounts = createAccounts(world);
      registerOutputs(world, accounts);
      registerDeliveryPapers(world);
      registerStockPapers(world);
      registerMenuPapers(world);
      const operations = {
        ...coreModule(world),
        ...staffModule(world),
        ...kitchenModule(world),
        ...catalogModule(world),
        ...floorModule(world),
        ...partyModule(world, accounts),
        ...treasuryModule(world),
        ...ordersModule(world),
        ...billingModule(world),
        ...deliveryModule(world),
        ...reservationsModule(world),
        ...pricingModule(world),
        ...inventoryModule(world),
        ...recipesModule(world),
        ...loyaltyModule(world),
        ...shellModule(world),
        ...dashboardModule(world),
        ...transferModule(world),
        ...sampleModule(world, sector.sample ?? RESTAURANT_SAMPLE),
        ...sector.operations?.(world),
      };
      world.outputs.install();
      // The modules have said by now what kinds of place there are to keep.
      if (world.settings.entry(FOLLOWED_SETTING).version === null)
        engine.context.transaction(() => {
          world.services.cards.catchUp();
          world.settings.save(FOLLOWED_SETTING, true);
        });
      return operations;
    },
  });
};

export type { RestaurantDataHostOptions };
export { createRestaurantDataHost };
