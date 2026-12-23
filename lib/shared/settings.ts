import type { JsonValue } from "@handijitcom/data";

/** The settings the engine reads, by what they are about. */
const SETTING = Object.freeze({
  /** The kind of business chosen at the first start (`core.preset.apply`); it never changes. */
  kind: "preset",
  /** The ready entries put in once: one the user removed stays removed. */
  installed: "preset.installed",
  /** The VAT a new product is written with when its card says none (`Pct2`). */
  vatFood: "vat.food",
  vatAlcohol: "vat.alcohol",
} as const);

/** Every setting's value until the user changes it. */
const SETTING_DEFAULTS: Readonly<Record<string, JsonValue>> = Object.freeze({
  [SETTING.kind]: null,
  [SETTING.installed]: [],
  // Yeme içme and alcoholic drinks (program-docs `YASAL.md`); the user changes them in Kurallar.
  [SETTING.vatFood]: 1000,
  [SETTING.vatAlcohol]: 2000,
});

export { SETTING, SETTING_DEFAULTS };
