import {
  defineSectorModule,
  migrateModules,
} from "@handijitcom/engine-kit/sqlite";
import {
  RESTAURANT_MIGRATION_CHAIN,
  RESTAURANT_TABLES,
} from "@handijitcom/engine-restaurant/sqlite";
import { createTestWorld } from "@handijitcom/engine-restaurant/testing";
import type { TestWorldOptions } from "@handijitcom/engine-restaurant/testing";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";

const open = (options: TestWorldOptions = {}) => {
  const world = createTestWorld(options);
  onTestFinished(world.close);
  return world;
};

describe("the migration chain", () => {
  it("makes every declared table and changes nothing the second time", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(db, RESTAURANT_MIGRATION_CHAIN);
    const made = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name GLOB 'restaurant_*'"
      )
      .all()
      .map((row) => String(row["name"]));
    expect(made.sort()).toEqual(
      [...RESTAURANT_TABLES.map(({ name }) => name), "restaurant_schema"].sort()
    );
    expect(
      migrateModules(db, RESTAURANT_MIGRATION_CHAIN).every(
        ({ from, to }) => from === to
      )
    ).toBe(true);
  });

  it("brings a file of the first version forward, its orders added up from an index alone", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(
      db,
      RESTAURANT_MIGRATION_CHAIN.map((module) =>
        module.name === "restaurant"
          ? { ...module, steps: module.steps.slice(0, 1) }
          : module
      )
    );
    const plan = (): string =>
      db
        .prepare(
          `EXPLAIN QUERY PLAN SELECT SUM(amount - discount) FROM restaurant_order_line
            WHERE order_id = 'x' AND deleted_at IS NULL AND is_comp = 0`
        )
        .all()
        .map((row) => String(row["detail"]))
        .join();
    expect(plan()).not.toContain("COVERING");
    migrateModules(db, RESTAURANT_MIGRATION_CHAIN);
    expect(plan()).toContain(
      "COVERING INDEX restaurant_order_line_sum_idx (order_id=?)"
    );
  });

  it("keeps the tills a closed day counted, and lets its date be closed once more", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(
      db,
      RESTAURANT_MIGRATION_CHAIN.map((module) =>
        module.name === "restaurant"
          ? { ...module, steps: module.steps.slice(0, 2) }
          : module
      )
    );
    const id = (no: number): string => String(no).padStart(36, "0");
    const at = "2026-12-22T20:00:00.000Z";
    const account = (no: number, owner: string | null): void => {
      db.prepare(
        `INSERT INTO treasury_account (id, created_at, updated_at, kind, name, currency, owner_type, owner_id)
          VALUES (?, ?, ?, 'cash', ?, 'TRY', ?, ?)`
      ).run(id(no), at, at, id(no), owner, owner);
    };
    account(1, null);
    account(2, null);
    account(3, "restaurant.courier");
    const session = (no: number, of: number, date: string): void => {
      db.prepare(
        `INSERT INTO treasury_session (id, created_at, updated_at, account_id, status, opened_at, opening_date,
            opening_count, closed_at, closing_date, expected, counted, difference)
          VALUES (?, ?, ?, ?, 'closed', ?, ?, 0, ?, ?, 0, 0, 0)`
      ).run(id(no), at, at, id(of), at, date, at, date);
    };
    session(11, 1, "2026-12-21");
    session(12, 1, "2026-12-22");
    session(13, 2, "2026-12-22");
    session(14, 3, "2026-12-22");
    const day = (no: number, date: string, isClosed: boolean): void => {
      db.prepare(
        `INSERT INTO restaurant_business_day (id, created_at, updated_at, business_date, status, opened_at, closed_at, totals_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, '{}')`
      ).run(
        id(no),
        at,
        at,
        date,
        isClosed ? "closed" : "open",
        at,
        isClosed ? at : null
      );
    };
    day(21, "2026-12-21", true);
    day(22, "2026-12-22", true);
    // What was sold after the closing had been put on the day after: it stays where it is.
    day(23, "2026-12-23", false);
    migrateModules(db, RESTAURANT_MIGRATION_CHAIN);
    expect(
      db
        .prepare(
          `SELECT business_day_id AS day, session_id AS till FROM restaurant_business_day_till
            ORDER BY session_id`
        )
        .all()
        .map((row) => ({ ...row }))
    ).toEqual([
      { day: id(21), till: id(11) },
      { day: id(22), till: id(12) },
      { day: id(22), till: id(13) },
    ]);
    expect(() => {
      day(24, "2026-12-22", true);
    }).not.toThrow();
  });

  it("ties what an older cancellation put back to it on the open day alone, no figure changed", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(
      db,
      RESTAURANT_MIGRATION_CHAIN.map((module) =>
        module.name === "restaurant"
          ? { ...module, steps: module.steps.slice(0, 2) }
          : module
      )
    );
    // Only the rows the step reads are written, not the cards they name.
    db.exec("PRAGMA foreign_keys = OFF");
    const id = (no: number): string => String(no).padStart(36, "0");
    const row = (table: string, values: Record<string, string | number>) => {
      const at = String(values["at"] ?? values["ordered_at"] ?? "2026-12-22");
      const all = { created_at: at, updated_at: at, ...values };
      db.prepare(
        `INSERT INTO ${table} (${Object.keys(all).join()}) VALUES (${Object.keys(all).fill("?").join()})`
      ).run(...Object.values(all));
    };
    const day = (no: number, date: string, status: string): void => {
      row("restaurant_business_day", {
        id: id(no),
        business_date: date,
        status,
        opened_at: date,
        ...(status === "closed" ? { closed_at: date } : {}),
        totals_json: "{}",
      });
    };
    const line = (no: number, qty: number, at: string, of?: number): void => {
      row("restaurant_order_line", {
        id: id(no),
        order_id: id(30),
        name: "Kebap",
        kitchen_name: "Kebap",
        tax_rate: 1_000,
        qty,
        amount: qty * 3,
        discount: 0,
        campaign_amount: 0,
        ordered_at: at,
        ...(of === undefined ? {} : { void_of_id: id(of) }),
      });
    };
    const used = (
      no: number,
      dayOf: number,
      of: number,
      kind: string,
      at: string
    ): void => {
      row("restaurant_consumption", {
        id: id(no),
        business_day_id: id(dayOf),
        order_line_id: id(of),
        material_id: id(90),
        warehouse_id: id(91),
        kind,
        qty: kind === "sale" ? 2_000 : -1_000,
        cost: 500,
        at,
      });
    };
    day(21, "2026-12-21", "closed");
    day(22, "2026-12-22", "open");
    line(40, 20_000, "2026-12-22T10:00");
    // Taken back in two parts, one after the other.
    line(41, -10_000, "2026-12-22T11:00", 40);
    line(42, -10_000, "2026-12-22T12:00", 40);
    line(43, 10_000, "2026-12-21T10:00");
    line(44, -10_000, "2026-12-21T11:00", 43);
    used(50, 22, 40, "sale", "2026-12-22T10:00");
    used(51, 22, 40, "return", "2026-12-22T11:00");
    used(52, 22, 40, "waste", "2026-12-22T12:00");
    used(53, 21, 43, "return", "2026-12-21T11:00");
    row("restaurant_payment", {
      id: id(60),
      business_day_id: id(22),
      order_id: id(30),
      tender_id: id(92),
      amount: 30_000,
      tip: 1_000,
      at: "2026-12-22T13:00",
    });
    const read = (columns: string, table: string) =>
      db
        .prepare(`SELECT ${columns} FROM ${table} ORDER BY id`)
        .all()
        .map((each) => ({ ...each }));
    const figures = () => [
      read("id, qty, cost, kind", "restaurant_consumption"),
      read("id, amount, tip", "restaurant_payment"),
      read("id, qty, amount", "restaurant_order_line"),
    ];
    const before = figures();
    migrateModules(db, RESTAURANT_MIGRATION_CHAIN);
    expect(figures()).toEqual(before);
    expect(read("id, void_id", "restaurant_consumption")).toEqual([
      { id: id(50), void_id: null },
      { id: id(51), void_id: id(41) },
      { id: id(52), void_id: id(42) },
      { id: id(53), void_id: null },
    ]);
    expect(read("items_json", "restaurant_payment")).toEqual([
      { items_json: "{}" },
    ]);
  });
});

describe("the data process", () => {
  it("asks for the first start once and keeps its answer over a restart", () => {
    const world = open();
    expect(world.call("shell.firstRun")).toMatchObject({
      due: true,
      company: { name: "Örnek İşletme" },
    });
    world.call("shell.firstRun.done");
    world.restart();
    expect(world.call("shell.firstRun")).toMatchObject({ due: false });
  });

  it("keeps a setting under its version", () => {
    const world = open();
    world.call("core.settings.save", { key: "shell.zoom", value: 2 });
    expect(world.call("core.settings.get", { keys: ["shell.zoom"] })).toEqual({
      "shell.zoom": { value: 2, version: 1 },
    });
    expect(
      world.refusal("core.settings.save", {
        key: "shell.zoom",
        value: 3,
        version: 7,
      })
    ).toBe("VERSION_CONFLICT");
  });

  it("keeps a locked row, even from the undo", () => {
    let undo = (): unknown => undefined;
    const world = open({
      sector: {
        locks: {
          restaurant_setting: (row) =>
            row["value_json"] === '"kapandı"' ? "Bu kayıt kilitli." : null,
        },
        operations: (engine) => {
          ({ undo } = engine.undo);
          return {};
        },
      },
    });
    const save = (value: string, version?: number) =>
      world.call("core.settings.save", {
        key: "sample.note",
        value,
        ...(version === undefined ? {} : { version }),
      });
    save("açık");
    save("kapandı", 1);
    expect(() => undo()).toThrow("Bu kayıt kilitli.");
    expect(
      world.refusal("core.settings.save", {
        key: "sample.note",
        value: "başka",
        version: 2,
      })
    ).toBe("PERIOD_LOCKED");
    expect(world.call("core.settings.get", { keys: ["sample.note"] })).toEqual({
      "sample.note": { value: "kapandı", version: 2 },
    });
  });

  it("loads and removes the sector's sample", () => {
    const world = open({
      sector: {
        sample: (call) => {
          call("core.settings.save", { key: "sample.note", value: "örnek" });
        },
      },
    });
    const note = (): unknown =>
      world.call<Record<string, { value: unknown }>>("core.settings.get", {
        keys: ["sample.note"],
      })["sample.note"]?.value;
    // A setting is no record: it is not counted, and goes with the sample all the same.
    expect(world.call("sample.load")).toEqual({ rows: 0 });
    expect(note()).toBe("örnek");
    world.call("sample.clear");
    expect(note()).toBeNull();
    expect(open().call("sample.load")).toEqual({ rows: 0 });
  });

  it("answers the reports, the search and the transfer", () => {
    const world = open({ now: () => Date.parse("2026-12-22T09:00:00Z") });
    expect(world.call("dashboard.report.list")).toBeInstanceOf(Array);
    expect(world.call("shell.search", { text: "yok" })).toEqual([]);
    expect(world.call("transfer.export.tables")).toBeInstanceOf(Array);
    expect(
      world.refusal("outputs.render", { output: "yok", record: "1" })
    ).toBe("NOT_FOUND");
    expect(world.refusal("outputs.merge", { items: [] })).toBe("INVALID");
    expect(
      world.refusal("outputs.merge", {
        items: [{ output: "yok", record: "1" }],
      })
    ).toBe("NOT_FOUND");
  });

  it("throws a refusal with its fields: a test that fails says why", () => {
    const world = open();
    expect(() => world.call("outputs.merge", { items: [] })).toThrow(
      /^outputs\.merge: .+ items: .+/
    );
    const broken = open({
      sector: { sample: (call) => call("outputs.merge", { items: [] }) },
    });
    // Which step of the sample stopped it.
    expect(() => broken.call("sample.load")).toThrow(/"outputs\.merge"/);
  });

  it("takes a sector's tables and operations", () => {
    const world = open({
      sector: {
        modules: [
          defineSectorModule("deneme", {
            tables: [],
            steps: ["CREATE TABLE paket_deneme_not (id TEXT PRIMARY KEY);"],
          }),
        ],
        operations: ({ clock }) => ({ "sector.today": () => clock.today() }),
      },
    });
    expect(world.call("sector.today")).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(world.read("SELECT id FROM paket_deneme_not")).toEqual([]);
  });

  it("never keeps an empty message text", () => {
    const world = open();
    const key = "messaging.text.deneme";
    expect(world.refusal("core.settings.save", { key, value: " " })).toBe(
      "INVALID"
    );
  });

  it("prints an output under the company's letterhead", () => {
    const world = open({
      company: "Demir Ticaret",
      sector: {
        operations: ({ outputs }) => {
          outputs.register({
            code: "deneme",
            layouts: {
              A5: {
                key: "deneme",
                name: "Deneme",
                kind: "receipt",
                paper: "A5",
                source: "{{> letterhead}}<p>{{note}}</p>",
              },
            },
            title: () => "Deneme",
            data: (record, company) => ({
              company,
              document: { title: "DENEME", subtitle: "" },
              note: `Kayıt ${record}`,
            }),
          });
          return {
            "sector.saved": () => ({ ok: true, row: { id: "7" } }),
            "sector.none": () => null,
            "sector.count": () => ({ ok: true, rows: 2 }),
          };
        },
      },
    });
    const { html } = world.call<{ html: string }>("outputs.render", {
      output: "deneme",
      record: "12",
    });
    expect(html).toContain("Demir Ticaret");
    expect(html).toContain("Kayıt 12");
    // A record's save answers its row, a value of its own is answered as it is.
    expect(world.call("sector.saved")).toEqual({ id: "7" });
    expect(world.call("sector.none")).toBeNull();
    expect(world.call("sector.count")).toEqual({ ok: true, rows: 2 });
    expect(world.refusal("sector.none")).toBeUndefined();
  });

  it("says why a file does not open", () => {
    const broken = defineSectorModule("deneme", {
      tables: [],
      steps: ["BU SQL DEĞİL"],
    });
    expect(() => createTestWorld({ sector: { modules: [broken] } })).toThrow();
  });

  it("throws a fault with its code", () => {
    const world = open();
    expect(() => world.call("no.such.operation")).toThrow();
    world.call("core.settings.save", { key: "a", value: 1 });
    expect(() =>
      world.call("core.settings.save", { key: "a", value: 1, version: 9 })
    ).toThrow(/core\.settings\.save/);
  });
});
