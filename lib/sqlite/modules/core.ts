import { uniqueKey } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";
import {
  DOCUMENT_CHOICE_CHANNELS,
  documentChoiceOps,
} from "@handijitcom/doc-template/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  settingsOps,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  ORDER_KINDS,
  OUT_OF_ZONE_RULES,
  ROLL_PAPERS,
  REASON,
  restaurantError,
  SETTING,
  STOCK_REASONS,
} from "@handijitcom/engine-restaurant";
import type {
  OrderKind,
  OutOfZoneRule,
  ReasonKind,
  RollPaper,
} from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { nothing } from "../input";
import { installPresets } from "../presets";
import { RESTAURANT_TABLE } from "../schema";
import type { RestaurantWorld } from "../world";

/** A message text of Ayarlar › Mesaj metinleri: never empty. */
const messageText = z
  .string()
  .trim()
  .min(1, "Mesaj metni boş kalmaz.")
  .max(4000);

const rate = z
  .number()
  .int()
  .min(0, "KDV oranı sıfırdan küçük olmaz.")
  .max(10_000, "KDV oranı yüzde 100’ü geçmez.");

const printer = z.string().max(300);
const paper = z.enum(
  ROLL_PAPERS.map(({ value }) => value) as [RollPaper, ...RollPaper[]]
);

const RULES: Readonly<Record<string, z.ZodType>> = {
  // Chosen once, at the first start (`core.preset.apply`).
  [SETTING.kind]: z.never("İşletme türü sonradan değişmez."),
  [SETTING.installed]: z.never("Bu ayar elle değişmez."),
  [SETTING.vatFood]: rate,
  [SETTING.vatAlcohol]: rate,
  [SETTING.vatChecked]: z.boolean(),
  [SETTING.longOpen]: z.number().int().min(1).max(1_440),
  [SETTING.outOfZone]: z.enum(
    OUT_OF_ZONE_RULES.map(({ value }) => value) as [OutOfZoneRule]
  ),
  [SETTING.reservedBefore]: z.number().int().min(0).max(720),
  [SETTING.reservedFor]: z.number().int().min(15).max(1_440),
  [SETTING.callBefore]: z.number().int().min(0).max(72),
  [SETTING.printers]: z.object({
    receipt: z.object({ printer, paper }),
    stations: z.record(
      z.string(),
      z.object({
        printer,
        backup: printer,
        paper,
        copies: z.number().int().min(1).max(3),
        byKind: z
          .partialRecord(
            z.enum(ORDER_KINDS.map(({ value }) => value) as [OrderKind]),
            printer
          )
          .optional(),
      })
    ),
  }),
};

/** The rule of a setting's value, by its key; a setting without one keeps any JSON value. */
const schemaOf = (key: string): z.ZodType | undefined =>
  key.startsWith("messaging.text.") ? messageText : RULES[key];

const outputItem = z.object({
  output: z.string(),
  record: z.string(),
  layout: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

const reasonRecord = (data: DataContext): RecordService =>
  tableRecord(data, {
    table: RESTAURANT_TABLE.reason,
    select: "t.kind AS kind, t.label AS label, t.stock_effect AS stock_effect",
    name: "t.label_key",
    sorts: { label: "t.label_key", kind: "t.kind" },
    filters: { kind: "t.kind" },
    keys: { label: "label_key" },
    write: ({ previous, value }) => {
      const kind = value("kind") as ReasonKind;
      const label = value("label") as string;
      const label_key = uniqueKey(label);
      const twin = data.db
        .prepare(
          `SELECT 1 FROM restaurant_reason
            WHERE kind = ? AND label_key = ? AND id <> ? AND deleted_at IS NULL`
        )
        .get(kind, label_key, previous?.id ?? "");
      if (twin !== undefined)
        throw restaurantError("CONFLICT", "Bu neden listede var.", "label");
      return {
        kind,
        label,
        label_key,
        // Only what was sent to the kitchen has materials to give back.
        stock_effect: STOCK_REASONS.includes(kind)
          ? value("stock_effect")
          : "none",
      };
    },
  });

/** `core`: the kind of business, the settings, the reasons, the business day and the undo. */
const coreModule = (world: RestaurantWorld): OperationTable => {
  const {
    bridge,
    data,
    days,
    definition,
    operations,
    outputs,
    program,
    services,
    settings,
    takeBack,
    undo,
  } = world;
  const choices = documentChoiceOps(outputs);
  return {
    ...bridge(REASON, reasonRecord(data)),
    ...settingsOps(operations, { settings, schemaOf }),
    ...operationTable(operations, "core", {
      // The words of the kind chosen: they are read when asked, not when the file opened.
      "core.terms.get": operation({
        input: nothing,
        run: () => program.face().terms,
      }),
      "core.preset.apply": operation({
        input: z.object({ kind: z.string() }),
        write: true,
        run: ({ kind }) => {
          if (!definition.kinds.some(({ value }) => value === kind))
            throw restaurantError("INVALID", "İşletme türünü seçin.", "kind");
          if (settings.read(SETTING.kind) !== null)
            throw restaurantError(
              "WRONG_STATUS",
              "İşletme türü seçilmiş; sonradan değişmez."
            );
          settings.save(SETTING.kind, kind);
          program.become(kind);
          installPresets(world);
          return { kind, start: program.face().start };
        },
      }),
      "core.businessDay.state": operation({ input: nothing, run: days.state }),
      "core.businessDay.open": operation({
        input: nothing,
        write: true,
        run: () => {
          days.need();
          return days.state();
        },
      }),
      // The last change when it can be taken back, else nothing: a screen then offers no "Geri al"; `step` is what `core.undo` is asked with.
      "core.undo.peek": operation({
        input: nothing,
        run: () => {
          const last = undo.peek();
          return last === null || !takeBack.isOpen(last)
            ? null
            : { step: last.to, label: last.label };
        },
      }),
      "core.undo": operation({
        input: z.object({ step: z.number().int() }),
        write: true,
        run: ({ step }) => {
          const last = undo.peek();
          // Another change came after the one the message names: taking that back would surprise.
          if (last?.to !== step)
            throw restaurantError(
              "WRONG_STATUS",
              "Ardından başka bir değişiklik yapıldı; bu değişiklik artık geri alınmaz."
            );
          undo.undo();
          // Which table is taken when is worked out from the reservations, never undone itself.
          if (
            data.journal
              .read({ after: last.from, limit: last.to - last.from })
              .some(({ table }) => table === "scheduling_appointment")
          )
            services.scheduling.rebuild();
          return { label: last.label };
        },
      }),
      /**
       * Ayarlar's document choices: the logo, the phone and the note. The signatures and the VAT of a
       * paper are always printed.
       */
      [DOCUMENT_CHOICE_CHANNELS.get]: operation({
        input: z.unknown(),
        run: choices.get,
      }),
      [DOCUMENT_CHOICE_CHANNELS.save]: operation({
        input: z.unknown(),
        undo: "Belge seçenekleri",
        run: choices.save,
      }),
      "outputs.render": operation({ input: outputItem, run: outputs.render }),
      "outputs.merge": operation({
        input: z.object({ items: z.array(outputItem).min(1) }),
        run: ({ items }) => outputs.merge(items),
      }),
      "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
    }),
  };
};

export { coreModule };
