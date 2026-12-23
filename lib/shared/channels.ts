import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "@handijitcom/engine-kit";
import type { ChannelAccess } from "@handijitcom/engine-kit";

import { RECORDS, SERVICE_RECORDS } from "./records";

/** The outputs main asks the data process for, never a page. */
const RESTAURANT_OUTPUT_CHANNELS = Object.freeze([
  "outputs.render",
  "outputs.merge",
  "outputs.excel",
] as const);

/** The hand-written operations (engine document section 5.2), each with its access. */
const RESTAURANT_OPERATIONS: Readonly<Record<string, ChannelAccess>> =
  Object.freeze({
    "core.terms.get": "read",
    "core.preset.apply": "write",
    "core.businessDay.state": "read",
    "core.businessDay.open": "write",
    "core.undo.peek": "read",
    "core.undo": "write",
    "catalog.sales-grid": "read",
    "catalog.card": "read",
    "catalog.sold-out.set": "write",
    "floor.plan": "read",
    "floor.table.add-many": "write",
    "floor.layout.save": "write",
    "dashboard.report.list": "read",
    "dashboard.report.get": "read",
    "dashboard.report.page": "read",
  });

/** The engine's channels: the records', the shared operations and its own. */
const RESTAURANT_CHANNELS = engineChannels({
  records: [...RECORDS, ...SERVICE_RECORDS],
  operations: { ...ENGINE_KIT_OPERATIONS, ...RESTAURANT_OPERATIONS },
  internal: [...ENGINE_KIT_INTERNAL_CHANNELS, ...RESTAURANT_OUTPUT_CHANNELS],
});

export {
  RESTAURANT_CHANNELS,
  RESTAURANT_OPERATIONS,
  RESTAURANT_OUTPUT_CHANNELS,
};
