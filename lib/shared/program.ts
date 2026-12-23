import { checkProfile } from "@handijitcom/engine-kit";
import type { TermWords, TextRef } from "@handijitcom/engine-kit";

import { BUSINESS_KINDS } from "./kinds";
import { BASE_MODULES, MODULE_LIST, MODULE_NEEDS } from "./modules";
import { ENGINE_PRESETS } from "./presets";
import type { Presets } from "./presets";
import { ENGINE_TERMS } from "./terms";

/** The sidebar's items the engine has, Bugün first and Raporlar last. */
const MENU_ITEMS = Object.freeze([
  "today",
  "tables",
  "sale",
  "delivery",
  "reservations",
  "menu",
  "stock",
  "campaigns",
  "people",
  "cash",
  "staff",
  "reports",
] as const);

type MenuItemId = (typeof MENU_ITEMS)[number];

/** The items that are a module's: a program without the module has no such item. */
const MENU_MODULES: Partial<Readonly<Record<MenuItemId, string>>> =
  Object.freeze({
    tables: "floor",
    delivery: "delivery",
    reservations: "reservations",
    stock: "inventory",
    campaigns: "pricing",
  });

const isInMenu = (item: MenuItemId, modules: readonly string[]): boolean => {
  const module = MENU_MODULES[item];
  return module === undefined || modules.includes(module);
};

/** What a kind of business says over the program: a restaurant, a café, a counter. */
type SetupKind = {
  /** Kept in the setting `preset`; never changes. */
  readonly value: string;
  readonly label: string;
  /** One line under the choice at the first start. */
  readonly description?: string;
  readonly menu?: readonly MenuItemId[];
  /** The modules it has no use for. */
  readonly without?: readonly string[];
  readonly terms?: TermWords;
  readonly presets?: Partial<Presets>;
  /** The page the program opens on. Default the menu's first. */
  readonly start?: MenuItemId;
};

/** What a program's sector file says (engine document section 8). */
type RestaurantProgramSpec = {
  /** The program's id at Han Dijit; it names its licence, backups and update feed. */
  readonly id: string;
  /** The name people see, ASCII. */
  readonly name: string;
  /** The logo's pictogram (`@handijitcom/program-identity`). */
  readonly glyph: string;
  /** The sidebar, in order; default every item its modules have. */
  readonly menu?: readonly MenuItemId[];
  /** The program's modules; default every module of the engine. */
  readonly modules?: readonly string[];
  /** The sector's words over the engine's. */
  readonly terms?: TermWords;
  readonly presets?: Partial<Presets>;
  /** The kinds asked for at the first start; default the engine's, none for a program of one kind. */
  readonly kinds?: readonly SetupKind[];
};

/** A program as one kind of business sees it. */
type ProgramFace = {
  readonly menu: readonly MenuItemId[];
  readonly modules: readonly string[];
  readonly start: MenuItemId;
  readonly terms: TermWords;
  readonly presets: Presets;
  readonly isModuleOn: (module: string) => boolean;
  /** A word of the program; the key itself when it has none. */
  readonly term: (key: string) => string;
  /** The same for the screens: undefined when the program has none. */
  readonly lookup: (key: string) => string | undefined;
  /** A text of a definition as the user reads it: a term said in the program's words. */
  readonly text: (ref: TextRef) => string;
};

/** A program on the engine: the one object its three processes read. */
type RestaurantProgramDefinition = ProgramFace & {
  readonly id: string;
  readonly name: string;
  readonly glyph: string;
  readonly kinds: readonly SetupKind[];
  /** The program of a kind chosen at the first start; before that, and without a choice, itself. */
  readonly forKind: (kind: string | null) => ProgramFace;
};

const OWNER = "defineRestaurantProgram";

/** Builds a program from its sector's definition; a mistake in it is a `TypeError` at start. */
const defineRestaurantProgram = (
  spec: RestaurantProgramSpec
): RestaurantProgramDefinition => {
  const { glyph, id, kinds = BUSINESS_KINDS, name } = spec;

  const face = (kind: Partial<SetupKind>): ProgramFace => {
    const { without = [] } = kind;
    const unknown = without.find(
      (module) => !(MODULE_LIST as readonly string[]).includes(module)
    );
    if (unknown !== undefined)
      throw new TypeError(`${OWNER}: unknown module "${unknown}"`);
    const modules = (spec.modules ?? MODULE_LIST).filter(
      (module) => !without.includes(module)
    );
    const menu =
      kind.menu ??
      (spec.menu ?? MENU_ITEMS).filter((item) => isInMenu(item, modules));
    checkProfile(
      { menu, modules },
      {
        owner: OWNER,
        knownItems: MENU_ITEMS,
        knownModules: MODULE_LIST,
        moduleNeeds: MODULE_NEEDS,
      }
    );
    const orphan = menu.find((item) => !isInMenu(item, modules));
    if (orphan !== undefined)
      throw new TypeError(
        `${OWNER}: the menu item "${orphan}" needs the module "${String(MENU_MODULES[orphan])}"`
      );
    const missing = BASE_MODULES.filter((module) => !modules.includes(module));
    if (missing.length > 0)
      throw new TypeError(
        `${OWNER}: every program has the modules ${missing.join(", ")}`
      );
    const start = kind.start ?? (menu[0] as MenuItemId);
    if (!menu.includes(start))
      throw new TypeError(
        `${OWNER}: the program opens on "${start}", which its menu lacks`
      );
    const words = { ...spec.terms, ...kind.terms };
    const term = ENGINE_TERMS.of(words);
    return Object.freeze({
      menu,
      modules,
      start,
      terms: ENGINE_TERMS.all(words),
      presets: { ...ENGINE_PRESETS, ...spec.presets, ...kind.presets },
      isModuleOn: (module: string) => modules.includes(module),
      term,
      lookup: ENGINE_TERMS.lookup(words),
      text: (ref: TextRef) => (typeof ref === "string" ? ref : term(ref.term)),
    });
  };

  const base = face({});
  const faces = new Map(kinds.map((kind) => [kind.value, face(kind)]));
  return Object.freeze({
    ...base,
    id,
    name,
    glyph,
    kinds,
    forKind: (kind: string | null) => faces.get(kind ?? "") ?? base,
  });
};

export type {
  MenuItemId,
  ProgramFace,
  RestaurantProgramDefinition,
  RestaurantProgramSpec,
  SetupKind,
};
export { defineRestaurantProgram, MENU_ITEMS };
