import { uniqueKey } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { SETTING } from "@handijitcom/engine-restaurant";

import { RESTAURANT_TABLE } from "./schema";
import type { RestaurantWorld } from "./world";

/**
 * Puts in what the program starts with (engine document section 8): each entry once, by its
 * name, so that what the user changed, renamed or removed stays so.
 */
const installPresets = ({
  data,
  program,
  settings,
  till,
}: RestaurantWorld): void => {
  const { notes, reasons, stations, tenders } = program.face().presets;
  const entry = settings.entry(SETTING.installed);
  const installed = new Set(entry.value as string[]);
  const before = installed.size;
  const once = (key: string, put: () => void): void => {
    if (installed.has(key)) return;
    put();
    installed.add(key);
  };
  const reason = createStore(data, RESTAURANT_TABLE.reason);
  for (const { kind, label, stockEffect = "none" } of reasons)
    once(`reason:${kind}:${uniqueKey(label)}`, () => {
      reason.insert({
        kind,
        label,
        label_key: uniqueKey(label),
        stock_effect: stockEffect,
      });
    });
  const station = createStore(data, RESTAURANT_TABLE.station);
  for (const { name, targetMin } of stations)
    once(`station:${uniqueKey(name)}`, () => {
      station.insert({
        name,
        name_key: uniqueKey(name),
        target_min: targetMin,
      });
    });
  const note = createStore(data, RESTAURANT_TABLE.note_preset);
  for (const [sort, text] of notes.entries())
    once(`note:${uniqueKey(text)}`, () => {
      note.insert({ text, text_key: uniqueKey(text), sort });
    });
  for (const [sort, tender] of tenders.entries())
    once(`tender:${uniqueKey(tender.name)}`, () => {
      till.install({ ...tender, sort });
    });
  if (installed.size > before)
    settings.save(
      SETTING.installed,
      [...installed],
      entry.version ?? undefined
    );
};

export { installPresets };
