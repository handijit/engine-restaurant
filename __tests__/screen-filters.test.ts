/// <reference types="vite/client" />
// A list a screen asks for by something its record does not know is refused, and a screen that shows
// only what arrived shows nothing: every filter written in the screens is one the lists take.
import { ALL_RECORDS } from "@handijitcom/engine-restaurant";
import { expect, it, test } from "vitest";

import { openVenue } from "./support/restaurant";

const PAGES = import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The lists the screens ask for by name, with the names they are narrowed by. */
const asked = (): Set<string> => {
  const found = new Set<string>();
  for (const text of Object.values(PAGES))
    for (const [, channel, body] of text.matchAll(
      /"([\w.-]+):list",\s*\{[^;]*?\bfilters: \{((?:[^{}]|\{[^{}]*\})*)\}/gu
    ))
      for (const [, name] of (body as string)
        .replaceAll(/\[[^\]]*\]/gu, "")
        .matchAll(/(?:^|[,{])\s*(\w+)(?=\s*[:,]|\s*$)/gu))
        found.add(`${channel as string} ${name as string}`);
  return found;
};

it("takes every filter the screens send", () => {
  const known = new Map<string, readonly string[]>(
    ALL_RECORDS.map(({ channel = "", list }) => [
      channel,
      (list.filters ?? []).map(({ id }) => id),
    ])
  );
  const filters = [...asked()];
  expect(filters.length).toBeGreaterThan(6);
  expect(
    filters.filter((key) => {
      const [channel, name] = key.split(" ") as [string, string];
      return known.get(channel)?.includes(name) !== true;
    })
  ).toEqual([]);
});

// As the screens send them, the ones whose channel or value comes from a variable among them.
test.each([
  ["staff.employee", { active: true }],
  ["staff.employee", { active: false }],
  ["core.reason", { kind: ["credit_limit"] }],
  ["party.contact", { kind: ["customer"] }],
  ["party.contact", { kind: ["supplier"] }],
  ["party.address", { contact: ["018f3c1e-7a52-7c11-8d3a-5b6f0a1b2c3d"] }],
  ["inventory.warehouse", { active: true }],
  ["inventory.material", { active: true, state: ["expired", "enough"] }],
  ["inventory.material", { active: true, state: ["out", "critical"] }],
])("%s answers a screen that asks %j", (channel, filters) => {
  const { answer } = openVenue();
  expect(answer(`${channel}:list`, { filters })).toHaveProperty("rows");
});
