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
    "kitchen.board": "read",
    "kitchen.mark": "write",
    "kitchen.print.jobs": "read",
    "kitchen.printed": "write",
    "kitchen.unprinted": "read",
    "orders.get": "read",
    "orders.active": "read",
    "orders.line.add": "write",
    "orders.line.change": "write",
    "orders.line.drop": "write",
    "orders.line.void": "write",
    "orders.line.comp": "write",
    "orders.line.price": "write",
    "orders.discount": "write",
    "orders.send": "write",
    "orders.update": "write",
    "orders.move-table": "write",
    "orders.merge": "write",
    "orders.move-lines": "write",
    "orders.cancel": "write",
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
