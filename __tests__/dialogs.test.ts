/// <reference types="vite/client" />
// Every form of the engine is app-kit's WriteFormDialog: what is typed in it is not lost.
import { auditDialogs } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

const PAGES = import.meta.glob<string>("../lib/react/**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

it("has no dialog that drops what is typed without a question", () => {
  expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  expect(auditDialogs({ pages: PAGES })).toEqual([]);
});

// `useUnsavedWork` alone asks only at the window's close: the menu and Back would drop the draft.
it("asks before a screen of its own drops a draft", () => {
  expect(
    Object.entries(PAGES).flatMap(([path, source]) =>
      source.includes("useUnsavedWork") ? [path] : []
    )
  ).toEqual([]);
});
