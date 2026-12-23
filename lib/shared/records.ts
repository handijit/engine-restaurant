import type { RecordDefinition } from "@handijitcom/engine-kit";

import { INVOICE, NUMBER_SERIES, TENDER } from "./records/billing";
import {
  MENU,
  NOTE_PRESET,
  OPTION_GROUP,
  PRODUCT,
  PRODUCT_GROUP,
} from "./records/catalog";
import { CAMPAIGN, STAMP_RULE } from "./records/campaign";
import { REASON } from "./records/core";
import { HALL, TABLE } from "./records/floor";
import { STATION } from "./records/kitchen";
import { ZONE } from "./records/delivery";
import { ADDRESS, CONTACT } from "./records/party";
import { MATERIAL, RECIPE, WAREHOUSE } from "./records/stock";
import { EMPLOYEE } from "./records/staff";

/** The records engine-kit keeps itself (their tables come from the definition). */
const RECORDS: readonly RecordDefinition[] = Object.freeze([]);

/** The records a domain package or the engine's own service keeps (`serviceRecordOps`). */
const SERVICE_RECORDS: readonly RecordDefinition[] = Object.freeze([
  STATION,
  PRODUCT_GROUP,
  OPTION_GROUP,
  PRODUCT,
  MENU,
  NOTE_PRESET,
  CAMPAIGN,
  WAREHOUSE,
  MATERIAL,
  RECIPE,
  STAMP_RULE,
  HALL,
  TABLE,
  EMPLOYEE,
  CONTACT,
  ADDRESS,
  ZONE,
  TENDER,
  INVOICE,
  NUMBER_SERIES,
  REASON,
]);

/** Every record, in the order the export and the import list them. */
const ALL_RECORDS: readonly RecordDefinition[] = Object.freeze([
  ...RECORDS,
  ...SERVICE_RECORDS,
]);

/** Whether a record goes into the Excel export; one that declares no columns stays out. */
const isExported = (record: Pick<RecordDefinition, "export">): boolean =>
  typeof record.export === "object";

/** Whether a spreadsheet can bring the record in. */
const isImported = (record: Pick<RecordDefinition, "import">): boolean =>
  typeof record.import === "object";

export { ALL_RECORDS, isExported, isImported, RECORDS, SERVICE_RECORDS };
