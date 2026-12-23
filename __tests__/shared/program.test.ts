import {
  defineRestaurantProgram,
  isExported,
  isImported,
  MENU_ITEMS,
  MESSAGE_TEXTS,
  MODULE_LIST,
  OUTPUT_NAMES,
  RECORDS,
  reportGroups,
  restaurantReports,
  SERVICE_RECORDS,
  SETTING_DEFAULTS,
  RESTAURANT_CHANNELS,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

const SPEC = { id: "deneme", name: "Deneme", glyph: "program-frame" };

describe("a program on the engine", () => {
  it("has the engine's whole menu and every module unless its sector names fewer", () => {
    const program = defineRestaurantProgram(SPEC);
    expect(program.menu).toEqual(MENU_ITEMS);
    expect(program.modules).toEqual(MODULE_LIST);
    expect(program.isModuleOn("core")).toBe(true);
    expect(program.isModuleOn("unknown")).toBe(false);
  });

  it("is another program to each kind of business, once the kind is chosen", () => {
    const program = defineRestaurantProgram(SPEC);
    expect(program.forKind(null).term("order")).toBe("Adisyon");
    expect(program.forKind("cafe").term("order")).toBe("Sipariş");
    expect(program.forKind("unknown").start).toBe("today");
    const own = defineRestaurantProgram({
      ...SPEC,
      kinds: [
        { value: "a", label: "A", start: "cash", presets: { reasons: [] } },
        { value: "b", label: "B", menu: ["today", "staff", "reports"] },
      ],
    });
    expect(own.forKind("a").start).toBe("cash");
    expect(own.forKind("a").presets.reasons).toEqual([]);
    expect(own.forKind("b").menu).toEqual(["today", "staff", "reports"]);
  });

  it("refuses a mistake in a kind when it starts", () => {
    const kind = (spec: object) => () =>
      defineRestaurantProgram({
        ...SPEC,
        kinds: [{ value: "a", label: "A", ...spec }],
      });
    expect(kind({ without: ["bilinmeyen"] })).toThrow(/unknown module/);
    expect(kind({ without: ["staff"] })).toThrow(/every program has/);
    expect(kind({ menu: ["today", "reports"], start: "cash" })).toThrow(
      /opens on/
    );
  });

  it("refuses a module set that lacks what one of its modules needs", () => {
    expect(() =>
      defineRestaurantProgram({
        ...SPEC,
        modules: MODULE_LIST.filter((module) => module !== "core"),
      })
    ).toThrow(TypeError);
  });

  it("says the engine's words the sector's way", () => {
    const program = defineRestaurantProgram({
      ...SPEC,
      terms: {
        record: "Dosya",
        "record.plural": "Dosyalar",
        "record.acc": "dosyayı",
      },
    });
    expect(program.term("record")).toBe("Dosya");
    expect(program.lookup("record.plural")).toBe("Dosyalar");
    expect(program.lookup("unknown")).toBeUndefined();
    expect(program.text({ term: "record" })).toBe("Dosya");
    expect(program.text("Ad")).toBe("Ad");
    expect(program.terms["record.acc"]).toBe("dosyayı");
  });
});

describe("the engine's lists", () => {
  it("keeps the outputs to main and guards every write", () => {
    expect(RESTAURANT_CHANNELS.all).toContain("core.settings.get");
    expect(RESTAURANT_CHANNELS.all).not.toContain("outputs.render");
    expect(RESTAURANT_CHANNELS.internal).toContain("outputs.render");
    expect(RESTAURANT_CHANNELS.writes).toContain("core.settings.save");
    expect(RESTAURANT_CHANNELS.writes).not.toContain("dashboard.report.page");
  });

  it("puts every record and report in a module of the engine", () => {
    for (const { module } of [...RECORDS, ...SERVICE_RECORDS])
      expect(MODULE_LIST).toContain(module);
    const term = (key: string): string => key;
    const groups = reportGroups(term).map(({ id }) => id);
    for (const group of groups) expect(MODULE_LIST).toContain(group);
    const reports = restaurantReports({
      term,
      today: () => "2026-12-22",
      dishCosts: () => [],
      variance: () => [],
    });
    expect([...new Set(reports.map(({ group }) => group))].sort()).toEqual(
      [...groups].sort()
    );
  });

  it("has a default for every message text, with only the marks the text fills", () => {
    expect(SETTING_DEFAULTS).toMatchObject({ preset: null });
    for (const { setting, marks } of MESSAGE_TEXTS) {
      const known = new Set([...marks, "müşteri", "firma", "telefon"]);
      const used = [
        ...String(SETTING_DEFAULTS[setting]).matchAll(/\{([^}]+)\}/gu),
      ].map((match) => match[1] as string);
      expect(used.filter((mark) => !known.has(mark))).toEqual([]);
    }
  });

  it("exports and imports the records that say how", () => {
    expect(isExported({ export: { columns: ["name"] } })).toBe(true);
    expect(isExported({})).toBe(false);
    expect(isExported({ export: false })).toBe(false);
    expect(isImported({ import: {} })).toBe(true);
    expect(isImported({})).toBe(false);
    expect(isImported({ import: false })).toBe(false);
  });

  it("names every output", () => {
    for (const name of Object.values(OUTPUT_NAMES)) expect(name).not.toBe("");
  });
});
