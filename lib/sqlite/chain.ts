import { ACCESS_MODULE } from "@handijitcom/access/sqlite";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { COMMERCIAL_DOCUMENT_MODULE } from "@handijitcom/domain-commercial-document/sqlite";
import { CUSTOM_FIELD_MODULE } from "@handijitcom/domain-custom-field/sqlite";
import { EMPLOYEE_MODULE } from "@handijitcom/domain-employee/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { PRODUCT_MODULE } from "@handijitcom/domain-product/sqlite";
import { PROMOTION_MODULE } from "@handijitcom/domain-promotion/sqlite";
import { REMINDER_MODULE } from "@handijitcom/domain-reminder/sqlite";
import { SCHEDULING_MODULE } from "@handijitcom/domain-scheduling/sqlite";
import { STOCK_MODULE } from "@handijitcom/domain-stock/sqlite";
import { TAX_MODULE } from "@handijitcom/domain-tax/sqlite";
import { TREASURY_MODULE } from "@handijitcom/domain-treasury/sqlite";
import { PRINT_MODULE } from "@handijitcom/print/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";

import {
  ENGINE,
  RESTAURANT_SCHEMA_V1_SQL,
  RESTAURANT_SCHEMA_V2_SQL,
  RESTAURANT_SCHEMA_V3_SQL,
  RESTAURANT_TABLES,
} from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  ACCESS_MODULE,
  PRINT_MODULE,
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
  TAX_MODULE,
  CUSTOM_FIELD_MODULE,
  REMINDER_MODULE,
  PRODUCT_MODULE,
  STOCK_MODULE,
  COMMERCIAL_DOCUMENT_MODULE,
  TREASURY_MODULE,
  PROMOTION_MODULE,
  SCHEDULING_MODULE,
  EMPLOYEE_MODULE,
];

/** The engine's own module. */
const RESTAURANT_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: RESTAURANT_TABLES,
  steps: [
    RESTAURANT_SCHEMA_V1_SQL,
    RESTAURANT_SCHEMA_V2_SQL,
    RESTAURANT_SCHEMA_V3_SQL,
  ],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const RESTAURANT_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  RESTAURANT_MODULE,
]);

export { RESTAURANT_MIGRATION_CHAIN, RESTAURANT_MODULE };
