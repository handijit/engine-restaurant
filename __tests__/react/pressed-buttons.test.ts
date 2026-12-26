// A button that drops its work's promise (`onClick={() => void …}`) stands still until the answer
// and takes a second press. It returns the promise, or says itself that it is at work.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../lib/react");
/** A button's own handler, or the one given to a page's step, list or tile. */
const DROPPED = /onClick(?:=\{|: )(?:\([^)]*\)|\w+) =>\s*void (?!follow\()/g;

it("has no button that drops the promise of its work", () => {
  const found = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .flatMap((file) => {
      const text = readFileSync(join(ROOT, file), "utf8");
      return [...text.matchAll(DROPPED)]
        .filter(({ index }) => {
          const opened = text.lastIndexOf("Button\n", index);
          // A message's own action goes with its press.
          return (
            !text.slice(opened, index).includes("isLoading=") &&
            !/action: \{\s*label: [^{}]*$/.test(text.slice(0, index))
          );
        })
        .map(({ index }) => `${file}: ${text.slice(index, index + 60)}`);
    });
  expect(found).toEqual([]);
});
