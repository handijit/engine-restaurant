import { createStore } from "@handijitcom/data/sqlite";
import { ENGINE_PRESETS } from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { RESTAURANT_TABLE } from "../../lib/sqlite/schema";
import { openVenue } from "../support/restaurant";
import type { AnyRow } from "../support/restaurant";

describe("the kind of business", () => {
  it("is chosen once and stays over a restart", () => {
    const venue = openVenue({ kind: null });
    expect(venue.rows("core.reason")).toEqual([]);
    expect(venue.refusal("core.preset.apply", { kind: "otel" })).toBe(
      "INVALID"
    );
    expect(venue.call("core.preset.apply", { kind: "cafe" })).toEqual({
      kind: "cafe",
      start: "sale",
    });
    expect(venue.call("core.terms.get")).toMatchObject({ order: "Sipariş" });
    expect(venue.refusal("core.preset.apply", { kind: "restaurant" })).toBe(
      "WRONG_STATUS"
    );
    expect(
      venue.refusal("core.settings.save", {
        key: "preset",
        value: "restaurant",
      })
    ).toBe("INVALID");
    venue.restart();
    expect(venue.call("core.terms.get")).toMatchObject({ order: "Sipariş" });
  });

  it("brings the ready lists of the kind, its campaigns switched off", () => {
    const names = (kind: string, record: string): unknown[] =>
      openVenue({ kind })
        .rows(record)
        .map(({ name }) => name);
    expect(names("restaurant", "floor.hall")).toEqual([
      "Bahçe",
      "İç salon",
      "Teras",
    ]);
    expect(names("restaurant", "catalog.option-group")).toContain("Garnitür");
    expect(names("cafe", "floor.hall")).toEqual(["İç salon"]);
    expect(names("cafe", "catalog.option-group")).toContain("Süt türü");
    const cafe = openVenue({ kind: "cafe" });
    expect(cafe.reason("comp", "Personel içeceği")).toBeDefined();
    expect(cafe.call("core.terms.get")).toMatchObject({ waiter: "Barista" });
    expect(
      openVenue({ kind: "fast_food" })
        .rows("pricing.promotion")
        .map(({ name, status, summary }) => [name, status, summary])
    ).toEqual([
      ["2 al 1 öde", "off", "2 al 1 öde"],
      ["Öğle menüsü", "off", "%10"],
      ["Öğrenci indirimi", "off", "%10"],
    ]);
  });

  it("brings its ready reasons once: a removed one stays removed", () => {
    const venue = openVenue();
    const reasons = venue.rows("core.reason");
    expect(reasons).toHaveLength(ENGINE_PRESETS.reasons.length);
    const [{ id, version }] = reasons as [(typeof reasons)[number]];
    venue.call("core.reason:remove", { id, version });
    venue.restart();
    expect(venue.rows("core.reason")).toHaveLength(reasons.length - 1);
  });
});

describe("a reason", () => {
  it("is one of its kind, and has materials only where some were taken", () => {
    const venue = openVenue();
    const comp = venue.save("core.reason", {
      kind: "comp",
      label: "Doğum günü",
      stock_effect: "waste",
    });
    expect(comp).toMatchObject({ stock_effect: "none" });
    expect(
      venue.save("core.reason", { kind: "void", label: "Doğum günü" })
    ).toMatchObject({ stock_effect: "none" });
    expect(
      venue.refusal("core.reason:save", {
        kind: "comp",
        label: "DOĞUM GÜNÜ",
      })
    ).toBe("CONFLICT");
    expect(
      venue.save("core.reason", { label: "Doğum günü ikramı" }, comp as never)
    ).toMatchObject({ kind: "comp", label: "Doğum günü ikramı" });
  });

  it("is written down as it was said, on the open day", () => {
    const venue = openVenue();
    const { audit, context } = venue.engine();
    const reasonId = venue.reason("comp", "Gecikme nedeniyle");
    context.transaction(() => {
      const reason = audit.reasonOf("comp", { reasonId });
      audit.write({ action: "comp", amount: 9_500, note: " tatlı ", reason });
      audit.write({ action: "drawer_open" });
    });
    expect(() => audit.reasonOf("void", { reasonId })).toThrow(
      "Bir neden seçin."
    );
    expect(
      venue.read(
        `SELECT a.action, a.amount, a.reason, a.note, d.business_date AS day
          FROM restaurant_audit_event a
          JOIN restaurant_business_day d ON d.id = a.business_day_id ORDER BY a.rowid`
      )
    ).toEqual([
      {
        action: "comp",
        amount: 9_500,
        reason: "Gecikme nedeniyle",
        note: "tatlı",
        day: "2026-12-22",
      },
      {
        action: "drawer_open",
        amount: 0,
        reason: "",
        note: "",
        day: "2026-12-22",
      },
    ]);
  });
});

describe("the business day", () => {
  const close = (venue: ReturnType<typeof openVenue>): void => {
    const { context } = venue.engine();
    context.transaction(() =>
      context.db
        .prepare(
          "UPDATE restaurant_business_day SET status = 'closed', closed_at = '2026-12-23T01:00:00Z' WHERE status = 'open'"
        )
        .run()
    );
  };

  it("opens by itself and goes on past midnight until it is closed (S09)", () => {
    const venue = openVenue({ at: "2026-12-22T18:00" });
    expect(venue.call("core.businessDay.state")).toEqual({
      open: null,
      date: "2026-12-22",
    });
    const day = venue.call("core.businessDay.open");
    expect(day).toMatchObject({
      date: "2026-12-22",
      open: { date: "2026-12-22", isOverdue: false },
    });
    venue.at("2026-12-23T01:30");
    expect(venue.call("core.businessDay.open")).toEqual(day);
    venue.at("2026-12-24T00:30");
    expect(venue.call("core.businessDay.state")).toMatchObject({
      open: { date: "2026-12-22", isOverdue: true },
    });
  });

  it("writes what is sold after the closing to the day it is sold on", () => {
    const venue = openVenue({ at: "2026-12-22T18:00" });
    venue.call("core.businessDay.open");
    close(venue);
    venue.at("2026-12-22T23:00");
    expect(venue.call("core.businessDay.open")).toMatchObject({
      date: "2026-12-22",
    });
    close(venue);
    // A clock set back opens no day before the closed ones.
    venue.at("2026-12-20T10:00");
    expect(venue.call("core.businessDay.state")).toMatchObject({
      date: "2026-12-22",
    });
    venue.at("2026-12-26T10:00");
    expect(venue.call("core.businessDay.state")).toMatchObject({
      date: "2026-12-26",
    });
  });

  it("does not change once it is closed", () => {
    const venue = openVenue();
    venue.call("core.businessDay.open");
    close(venue);
    const { data } = venue.engine();
    const days = createStore<AnyRow>(data, RESTAURANT_TABLE.business_day);
    const [day] = venue.read<AnyRow>(
      "SELECT id, version FROM restaurant_business_day"
    ) as [AnyRow];
    expect(() =>
      days.update(day.id, day.version, { business_date: "2026-12-01" })
    ).toThrow("kapanmış gün değişmez");
  });
});

describe("Geri al", () => {
  it("takes back the last change only, and only by its own message", () => {
    const venue = openVenue();
    const reason = venue.save("core.reason", { kind: "comp", label: "Açılış" });
    const step = (): number =>
      venue.call<{ step: number }>("core.undo.peek").step;
    const first = step();
    venue.call("core.reason:remove", {
      id: reason.id,
      version: reason.version,
    });
    expect(venue.refusal("core.undo", { step: first })).toBe("WRONG_STATUS");
    venue.call("core.undo", { step: step() });
    expect(venue.call("core.reason:get", reason.id)).toMatchObject({
      label: "Açılış",
    });
  });

  it("offers nothing after a write that has none", () => {
    const venue = openVenue();
    venue.save("core.reason", { kind: "comp", label: "Açılış" });
    venue.call("core.businessDay.open");
    expect(venue.call("core.undo.peek")).toBeNull();
  });
});
