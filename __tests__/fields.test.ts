/// <reference types="vite/client" />
// What a record keeps, a screen asks for: a field no dialog names could only be written by an
// import.
import { auditRecordFields } from "@handijitcom/engine-kit/testing";
import { ALL_RECORDS } from "@handijitcom/engine-restaurant";
import { expect, it } from "vitest";

const PAGES = import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

it("asks for every field a record keeps", () => {
  expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  expect(auditRecordFields({ records: ALL_RECORDS, pages: PAGES })).toEqual([]);
});
