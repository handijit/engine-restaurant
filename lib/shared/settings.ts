import type { JsonValue } from "@handijitcom/data";

/** The settings the engine reads, by what they are about. */
const SETTING = Object.freeze({
  /** The kind of business chosen at the first start (`core.preset.apply`); it never changes. */
  kind: "preset",
  /** The ready entries put in once: one the user removed stays removed. */
  installed: "preset.installed",
} as const);

/** Every setting's value until the user changes it. */
const SETTING_DEFAULTS: Readonly<Record<string, JsonValue>> = Object.freeze({
  [SETTING.kind]: null,
  [SETTING.installed]: [],
});

export { SETTING, SETTING_DEFAULTS };
