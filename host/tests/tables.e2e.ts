// Every table on the smallest window (1280×720): its last column of money stands inside the box the
// table is seen in, also beside a long description, and no amount is cut. `LOOK=<folder>` keeps a
// picture of every screen walked.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { launchHost, passFirstStart, test } from "./launch";

const OUT = process.env["LOOK"];
const LONG =
  "Geçen haftaki yemeğin kalan farkı, müşteriyle telefonda konuşulup anlaşıldı";

/** What stands outside, as "Hesap dökümü: Bakiye +42 px". */
const outside = (page: Page): Promise<string[]> =>
  page.evaluate((long) => {
    const money = /\d,\d{2}(?:\s(?:TL|USD|EUR|GBP|g))?(?:\s\p{L}+)?$/u;
    const found: string[] = [];
    for (const table of document.querySelectorAll("table")) {
      if (!table.checkVisibility()) continue;
      const heads = [...table.querySelectorAll("thead tr:last-child > *")];
      const rows = [
        ...table.querySelectorAll<HTMLTableRowElement>("tbody tr"),
      ].slice(0, 30);
      const told = heads.findIndex((head) =>
        /^Açıklama/u.test(head.textContent.trim())
      );
      if (told !== -1)
        for (const row of rows) {
          const cell = row.cells[told];
          if (cell === undefined || row.cells.length !== heads.length) continue;
          const text = document
            .createTreeWalker(cell, NodeFilter.SHOW_TEXT)
            .nextNode();
          if (text !== null) text.nodeValue = long;
        }
      let box: Element = table;
      while (
        box.parentElement !== null &&
        getComputedStyle(box).overflowX === "visible"
      )
        box = box.parentElement;
      const edge =
        box.getBoundingClientRect().left + box.clientLeft + box.clientWidth;
      const cells = rows
        .filter((row) => row.cells.length === heads.length)
        .map((row) => [...row.cells]);
      const last = Math.max(
        -1,
        ...cells.flatMap((row) =>
          row.flatMap((cell, at) =>
            money.test(cell.innerText.trim()) ? [at] : []
          )
        )
      );
      if (last === -1) continue;
      const name = `${table.getAttribute("aria-label") ?? ""} › ${heads[last]?.textContent.trim() ?? ""}`;
      const over = Math.max(
        ...cells.map((row) => row[last]!.getBoundingClientRect().right - edge)
      );
      if (over > 1) found.push(`${name} +${String(Math.round(over))} px`);
      if (
        cells.some((row) =>
          row.some(
            (cell) =>
              money.test(cell.innerText.trim()) &&
              cell.scrollWidth > cell.clientWidth + 1
          )
        )
      )
        found.push(`${name}: a cut amount`);
    }
    return found;
  }, LONG);

test("every table shows its last amount at 1280×720", async () => {
  test.setTimeout(25 * 60_000);
  const { app, page } = await launchHost();
  await app.evaluate(({ BrowserWindow, nativeTheme }) => {
    nativeTheme.themeSource = "light";
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 720);
  });
  page.setDefaultTimeout(6_000);
  await passFirstStart(page, { company: "Demir Lokantası", isSample: true });
  const content = page
    .locator(".hd-app-shell__content")
    .filter({ visible: true });
  const found: string[] = [];
  let count = 0;
  const look = async (place: string): Promise<void> => {
    await page.waitForTimeout(400);
    count += 1;
    if (OUT !== undefined) {
      mkdirSync(OUT, { recursive: true });
      await page.screenshot({
        path: join(
          OUT,
          `${String(count).padStart(3, "0")}-${place.replaceAll(/[^\p{L}\d]+/gu, "-")}.png`
        ),
      });
    }
    found.push(...(await outside(page)).map((each) => `${place}: ${each}`));
  };
  const close = async (): Promise<void> => {
    for (let turn = 0; turn < 4; turn += 1) {
      if ((await page.getByRole("dialog").count()) === 0) return;
      await page.keyboard.press("Escape");
      await page.waitForTimeout(250);
    }
  };
  const go = (item: string): Promise<void> =>
    page.getByRole("link", { name: item }).first().click();
  /** The names of the tabs of the page on view, their counts left out. */
  const tabs = async (): Promise<string[]> =>
    (
      await content
        .getByRole("tablist")
        .first()
        .getByRole("tab")
        .allInnerTexts()
    ).map((name) => name.replace(/\s*\d+$/u, "").trim());
  const press = (name: string): Promise<void> =>
    content.getByRole("tab", { name }).first().click();
  const items = await page
    .locator("nav a")
    .filter({ visible: true })
    .evaluateAll((all) =>
      all
        .filter((item) => item.getBoundingClientRect().right <= 260)
        .map((item) =>
          (item.getAttribute("aria-label") ?? item.textContent)
            .replace(/\d+$/, "")
            .trim()
        )
        .filter((name) => name !== "")
    );
  for (const item of new Set(items)) {
    await go(item);
    await look(item);
    // Yardım is a panel over the page, not a page of its own.
    if ((await page.getByRole("dialog").count()) > 0) {
      await close();
      continue;
    }
    if (item === "Raporlar") {
      const reports = content.getByRole("button");
      for (const name of await reports.allInnerTexts()) {
        await go(item);
        await content.getByRole("button", { name }).first().click();
        await look(`Rapor ${name.split("\n")[0] ?? ""}`);
        await go(item);
      }
      continue;
    }
    const lists = await tabs();
    for (const list of lists.length === 0 ? [""] : lists) {
      if (list !== "") {
        await go(item);
        await press(list);
        await look(`${item} › ${list}`);
      }
      const cell = content
        .getByRole("table")
        .first()
        .locator("tbody tr")
        .first()
        .getByRole("cell")
        .filter({
          hasNot: page.locator('a, button, input, [data-ui-cell-stop="open"]'),
        })
        .first();
      const heading = await content.getByRole("heading").first().innerText();
      if ((await cell.count()) === 0) continue;
      await cell.click();
      await page.waitForTimeout(500);
      if ((await page.getByRole("dialog").count()) > 0) {
        await look(`${item} › ${list} : satır`);
        await close();
        continue;
      }
      const opened = await content.getByRole("heading").first().innerText();
      if (opened === heading) continue;
      await look(`${item} › ${list} : ${opened}`);
      for (const part of await tabs()) {
        await press(part);
        await look(`${item} › ${list} : ${opened} › ${part}`);
      }
    }
  }
  await app.close();
  expect(count).toBeGreaterThan(20);
  expect(found).toEqual([]);
});

// A long history has wider amounts than the first customer's: the statement of every customer and
// every supplier is opened.
test("every statement shows its balance at 1280×720", async () => {
  test.setTimeout(25 * 60_000);
  const { app, page } = await launchHost();
  await app.evaluate(({ BrowserWindow, nativeTheme }) => {
    nativeTheme.themeSource = "light";
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 720);
  });
  page.setDefaultTimeout(6_000);
  await passFirstStart(page, { company: "Demir Lokantası", isSample: true });
  const content = page
    .locator(".hd-app-shell__content")
    .filter({ visible: true });
  const found: string[] = [];
  for (const list of [/^Müşteriler/u, /^Tedarikçiler/u]) {
    /** The rows of the list, all of them: it draws its first ones and a button for the rest. */
    const rows = async () => {
      await page.getByRole("link", { name: "Müşteriler" }).first().click();
      await content.getByRole("tab", { name: list }).first().click();
      const all = content.getByRole("table").first().locator("tbody tr");
      await all.first().waitFor();
      const more = content.getByRole("button", { name: "Daha fazla göster" });
      while ((await more.count()) > 0) {
        const before = await all.count();
        await more.first().click();
        await expect.poll(() => all.count()).toBeGreaterThan(before);
      }
      return all;
    };
    const count = await (await rows()).count();
    let opened = 0;
    for (let at = 0; at < count; at += 1) {
      const row = (await rows()).nth(at);
      const name = (await row.getByRole("cell").first().innerText()).split(
        "\n"
      )[0] as string;
      await row.getByRole("cell").first().click();
      await content.getByRole("heading", { name }).first().waitFor();
      await content.getByRole("tab", { name: /^Hesap dökümü/u }).click();
      await page.waitForTimeout(400);
      opened += 1;
      found.push(...(await outside(page)).map((each) => `${name}: ${each}`));
    }
    console.log(`${String(list)}: ${String(opened)} statements`);
    expect(opened).toBeGreaterThan(0);
  }
  await app.close();
  expect(found).toEqual([]);
});
