import { registerCustomFieldFunctions } from "@handijitcom/domain-custom-field/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import { serviceRecordOps } from "@handijitcom/engine-kit";
import type {
  FieldMap,
  RecordDefinition,
  RecordService,
} from "@handijitcom/engine-kit";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineModule,
  EngineWorld,
  OperationTable,
  OperationWorld,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";
import { SETTING, SETTING_DEFAULTS } from "@handijitcom/engine-restaurant";
import type { RestaurantProgramDefinition } from "@handijitcom/engine-restaurant";

import { createAudit } from "./audit";
import type { Audit } from "./audit";
import { createBusinessDays } from "./business-day";
import type { BusinessDays } from "./business-day";
import { createCampaigns } from "./campaigns";
import { createCatalog } from "./catalog";
import type { Catalog } from "./catalog";
import { createCounts } from "./counts";
import type { Counts } from "./counts";
import { createCouriers } from "./couriers";
import type { Couriers } from "./couriers";
import { createDayEnd } from "./day-end";
import type { DayEnd } from "./day-end";
import { createDeliveries } from "./deliveries";
import type { Deliveries } from "./deliveries";
import { createGoods } from "./goods";
import type { Goods } from "./goods";
import { createOrderList, createOrderTotals } from "./order-list";
import type { OrderList, OrderTotals } from "./order-list";
import { createOrders } from "./orders";
import type { LineEvent, Orders } from "./orders";
import { createPapers } from "./papers";
import type { Papers } from "./papers";
import { createPayments } from "./payments";
import type { Payments } from "./payments";
import { createRecipes } from "./recipes";
import type { Recipes } from "./recipes";
import { createStamps } from "./stamps";
import type { Stamps } from "./stamps";
import { createPurchaseOrders } from "./purchase-orders";
import type { PurchaseOrders } from "./purchase-orders";
import { createStockroom, packFactor } from "./stockroom";
import type { Stockroom } from "./stockroom";
import { createTickets } from "./tickets";
import { createTill } from "./till";
import type { Till } from "./till";
import { createTips } from "./tips";
import type { Tips } from "./tips";
import type { LiveProgram } from "./live-program";
import { SETTING_TABLE } from "./schema";
import { createServices } from "./services";
import type { RestaurantServices } from "./services";
import { createTakeBack } from "./undo";
import type { TakeBack } from "./undo";

/** What a world is made with. */
type WorldOptions = {
  readonly definition: RestaurantProgramDefinition;
  readonly program: LiveProgram;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
  /** The sector's tables. */
  readonly sectorModules?: readonly EngineModule[] | undefined;
};

/** One open file's services (`createWorld`). */
type RestaurantWorld = EngineWorld & {
  readonly definition: RestaurantProgramDefinition;
  /** The program as the kind chosen at the first start says it. */
  readonly program: LiveProgram;
  readonly data: DataContext;
  readonly operations: OperationWorld;
  readonly takeBack: TakeBack;
  readonly clock: CompanyClock;
  readonly settings: SettingStore;
  readonly outputs: Outputs;
  readonly days: BusinessDays;
  readonly audit: Audit;
  /** What is on sale, as the sale and the kitchen read it. */
  readonly catalog: Catalog;
  /** The orders and their lines: every change of one goes through here. */
  readonly orders: Orders;
  readonly orderList: OrderList;
  readonly orderTotals: OrderTotals;
  /** Where the money of each way to pay is kept. */
  readonly till: Till;
  /** The orders' money: payments, debts and what is given back. */
  readonly payments: Payments;
  readonly tips: Tips;
  /** The orders that leave the place, and the couriers' cash. */
  readonly deliveries: Deliveries;
  readonly couriers: Couriers;
  /** The bills and the address slips, each kept as it was printed. */
  readonly papers: Papers;
  readonly stockroom: Stockroom;
  readonly recipes: Recipes;
  readonly goods: Goods;
  readonly purchases: PurchaseOrders;
  readonly counts: Counts;
  readonly stamps: Stamps;
  readonly dayEnd: DayEnd;
  /** The domain packages' services. */
  readonly services: RestaurantServices;
  /**
   * A record's channels over the service that keeps it, known from then on to the records that
   * refer to it.
   */
  readonly bridge: <F extends FieldMap>(
    definition: RecordDefinition<F>,
    service: RecordService
  ) => OperationTable;
  /** The service that keeps a bridged record. */
  readonly record: (id: string) => RecordService;
};

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings, the outputs, the business day and the domain packages.
 */
const createWorld = (
  engine: EngineWorld,
  { definition, program, sectorModules, stylesheet }: WorldOptions
): RestaurantWorld => {
  const { context, undo } = engine;
  const { data } = context;
  registerCustomFieldFunctions(engine.db.raw as never);
  const records = new Map<string, RecordService>();
  const takeBack = createTakeBack(engine, sectorModules);
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction: takeBack.transaction,
  };
  const clock = createCompanyClock(data);
  const days = createBusinessDays(data, clock);
  const audit = createAudit(data, { clock, days });
  const settings = createSettingStore(data, {
    table: SETTING_TABLE,
    defaults: SETTING_DEFAULTS,
  });
  const services = createServices(context, clock, settings);
  const catalog = createCatalog(data, days, services.products.vat);
  const till = createTill(data, { days, treasury: services.treasury });
  /** The modules told what becomes of a line, each made after the orders. */
  const followers: [string, (event: LineEvent) => void][] = [];
  const orders = createOrders(data, {
    audit,
    campaigns: createCampaigns(services.promotions, data.db),
    catalog,
    days,
    now: clock.now,
    emit: (event) => {
      for (const [module, follow] of followers)
        if (program.isModuleOn(module)) follow(event);
    },
    feeRate: () => settings.read(SETTING.vat) as number,
    tickets: createTickets(data, clock.now),
  });
  const outputs = createOutputs({
    data,
    store: createDocTemplateStore(data),
    company: () => companyLetterhead(data, settings),
    stylesheet,
  });
  const work = { audit, days, now: clock.now, orders, services, till };
  const deliveries = createDeliveries(data, { ...work, settings });
  const money = { ...work, deliveries };
  const payments = createPayments(data, money);
  const stockroom = createStockroom(data, { clock, services });
  const packOf = packFactor(data);
  const purchases = createPurchaseOrders(data, {
    clock,
    packOf,
    payments,
    services,
    stockroom,
  });
  const recipes = createRecipes(data, { days, now: clock.now, stockroom });
  const stamps = createStamps(data, { days, now: clock.now, orders });
  followers.push(["recipes", recipes.follow], ["loyalty", stamps.follow]);
  const world: Omit<RestaurantWorld, "dayEnd"> = {
    ...engine,
    definition,
    program,
    data,
    operations,
    takeBack,
    clock,
    settings,
    outputs,
    days,
    audit,
    catalog,
    orders,
    orderList: createOrderList(data, payments.owed),
    orderTotals: createOrderTotals(data),
    till,
    payments,
    stockroom,
    recipes,
    purchases,
    goods: createGoods(data, {
      clock,
      days,
      packOf,
      payments,
      purchases,
      services,
      stockroom,
      till,
    }),
    counts: createCounts(data, { clock, services, stockroom }),
    stamps,
    tips: createTips(data, money),
    deliveries,
    couriers: createCouriers(data, money),
    papers: createPapers(data, { now: clock.now, outputs }),
    services,
    bridge: (record, service) => {
      records.set(record.id, service);
      return serviceRecordOps(record, service, {
        track: undo.track,
        isModuleOn: program.isModuleOn,
        text: program.text,
        transaction: takeBack.transaction,
        batches: engine.serviceImports,
        refs: (id) => records.get(id),
      });
    },
    record: (id) => records.get(id) as RecordService,
  };
  return { ...world, dayEnd: createDayEnd(world) };
};

export type { RestaurantWorld, WorldOptions };
export { createWorld };
