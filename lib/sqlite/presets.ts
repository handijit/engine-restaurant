import { uniqueKey } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { ONE, SETTING } from "@handijitcom/engine-restaurant";

import { FLAG } from "./campaigns";
import { RESTAURANT_TABLE } from "./schema";
import type { RestaurantWorld } from "./world";

/**
 * Puts in what the program starts with (engine document section 8): each entry once, by its
 * name, so that what the user changed, renamed or removed stays so.
 */
const installPresets = ({
  data,
  program,
  services: { promotions },
  settings,
  till,
}: RestaurantWorld): void => {
  const { campaigns, halls, notes, optionGroups, reasons, stations, tenders } =
    program.face().presets;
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
  const optionGroup = createStore(data, RESTAURANT_TABLE.option_group);
  const option = createStore(data, RESTAURANT_TABLE.option);
  for (const [
    sort,
    { max = 1, min = 0, name, options },
  ] of optionGroups.entries())
    once(`option-group:${uniqueKey(name)}`, () => {
      const { id } = optionGroup.insert({
        name,
        name_key: uniqueKey(name),
        min_select: min,
        max_select: max,
        sort,
      });
      for (const [place, each] of options.entries())
        option.insert({
          group_id: id as string,
          name: each.name,
          name_key: uniqueKey(each.name),
          price_delta: 0,
          effect: each.effect,
          kitchen_label: each.kitchenLabel ?? "",
          sort: place,
        });
    });
  const hall = createStore(data, RESTAURANT_TABLE.hall);
  for (const [sort, name] of halls.entries())
    once(`hall:${uniqueKey(name)}`, () => {
      hall.insert({ name, name_key: uniqueKey(name), sort });
    });
  for (const { buy, days, from, name, pay, percent, to } of campaigns)
    once(`campaign:${uniqueKey(name)}`, () => {
      promotions.rules.save({
        name,
        active: false,
        effect:
          percent === undefined
            ? {
                kind: "buyXPayY",
                buy: (buy as number) * ONE,
                pay: (pay as number) * ONE,
              }
            : { kind: "percent", pct2: percent, target: "lines" },
        condition: {
          items: [],
          groups: [],
          validFrom: null,
          validTo: null,
          days: [...(days ?? [])],
          timeFrom: from ?? null,
          timeTo: to ?? null,
          excludeFlags: [FLAG.alcohol],
        },
      });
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
