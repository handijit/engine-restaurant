// Every table on the smallest window (1280×720): its last column of money stands inside the box the
// table is seen in, also beside long names and descriptions, and no amount is cut. `LOOK=<folder>` keeps a
// picture of every screen walked.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { ask, menu, openRow, tab } from "./drive";
import type { Row } from "./drive";
import { launchHost, passFirstStart, test } from "./launch";

const OUT = process.env["LOOK"];
const LONG =
  "Geçen haftaki yemeğin kalan farkı, müşteriyle telefonda konuşulup anlaşıldı";

const NAME = "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi";
/** The columns whose words have no end: whoever it is, whatever was sold or came in. */
const NAMED =
  "^(Ad|Müşteri|Kime|Kimden|Kişi|Çalışan|Kurye|Tedarikçi|Son alınan yer|Malzeme|Ürün|Porsiyon|Yer|Ne istendi|İstenen malzeme|Gelen malzeme|Belge|Adres|Kampanya|Ödeme türü|Depo|Not|Grup|Garson)$";
/** Seven digits before the comma. */
const AMOUNT = 123_456_789;

/**
 * Writes long words into those columns of the tables on view, and seven digits into their amounts.
 * An account's statement decides by its words which of them wrap: it is measured with saved ones.
 */
const fill = (page: Page): Promise<void> =>
  page.evaluate(
    ({ long, name, named }) => {
      for (const table of document.querySelectorAll("table")) {
        if (
          !table.checkVisibility() ||
          table.getAttribute("aria-label") === "Hesap dökümü"
        )
          continue;
        const heads = [...table.querySelectorAll("thead tr:last-child > *")];
        for (const row of [
          ...table.querySelectorAll<HTMLTableRowElement>("tbody tr"),
        ].slice(0, 30)) {
          if (row.cells.length !== heads.length) continue;
          for (const [at, cell] of [...row.cells].entries()) {
            const text = document
              .createTreeWalker(cell, NodeFilter.SHOW_TEXT)
              .nextNode();
            const said = text?.nodeValue ?? "";
            if (text === null) continue;
            const label = heads[at]?.textContent.trim() ?? "";
            if (/^-?\d[\d.]*,\d\d\sTL/u.test(said))
              text.nodeValue = said.replace(/\d[\d.]*,\d\d/u, "1.234.567,89");
            // A count under such a heading ("3 çeşit") stays one.
            else if (/^\d/u.test(said)) continue;
            else if (label.startsWith("Açıklama")) text.nodeValue = long;
            else if (new RegExp(named, "u").test(label)) text.nodeValue = name;
          }
        }
      }
    },
    { long: LONG, name: NAME, named: NAMED }
  );

/** What stands outside, as "Hesap dökümü: Bakiye +42 px". */
const outside = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const money = /\d,\d{2}(?:\s(?:TL|USD|EUR|GBP|g))?(?:\s\p{L}+)?$/u;
    const found: string[] = [];
    for (const table of document.querySelectorAll("table")) {
      if (!table.checkVisibility()) continue;
      const heads = [...table.querySelectorAll("thead tr:last-child > *")];
      const rows = [
        ...table.querySelectorAll<HTMLTableRowElement>("tbody tr"),
      ].slice(0, 30);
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
  });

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
    await fill(page);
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

test("saved long names leave the amounts of the lists, the till and the statements in sight", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 720);
  });
  await passFirstStart(page, { company: "Demir Lokantası", isSample: true });
  const date = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Europe/Istanbul",
  });
  const { value: tenders } = (await ask(page, "treasury.tenders")) as {
    value: readonly Row[];
  };
  const cash = tenders.find((tender) => tender["kind"] === "cash")?.["id"];
  await ask(page, "treasury.entry", {
    kind: "income",
    tender: cash,
    amount: 3 * AMOUNT,
    description: LONG,
  });
  for (const [name, kind] of [
    [NAME, "customer"],
    [`${NAME} Şubesi`, "supplier"],
  ]) {
    const { row: person } = (await ask(page, "party.contact:save", {
      id: null,
      version: null,
      name,
      kind,
      phone: kind === "customer" ? "0532 111 22 33" : "0532 111 22 44",
    })) as { row: Row };
    if (kind === "supplier") {
      await ask(page, "treasury.entry", {
        kind: "supplier",
        tender: cash,
        amount: AMOUNT,
        description: LONG,
        contact: person["id"],
      });
      continue;
    }
    for (const description of [LONG, NAME])
      await ask(page, "party.charge", {
        contact: person["id"],
        amount: AMOUNT,
        date,
        description,
      });
    await ask(page, "billing.collect", {
      contact: person["id"],
      amount: AMOUNT,
      tender: cash,
    });
    // An invoice of a paid bill, written to the same long name.
    const { value: bills } = (await ask(page, "orders.list", {
      limit: 200,
    })) as { value: { rows: readonly Row[] } };
    const paid = bills.rows.find(
      ({ isRefund, status }) => status === "paid" && isRefund !== true
    );
    await ask(page, "billing.invoice.draft", {
      order: paid?.["id"],
      contact: person["id"],
    });
  }
  const content = page
    .locator(".hd-app-shell__content")
    .filter({ visible: true });
  const found: string[] = [];
  const look = async (where: string, words: string): Promise<void> => {
    await expect(
      content.getByRole("row").filter({ hasText: words }).first()
    ).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath(`${where}.png`) });
    found.push(...(await outside(page)).map((each) => `${where}: ${each}`));
  };
  for (const [list, name] of [
    [/^Müşteriler/u, NAME],
    [/^Tedarikçiler/u, `${NAME} Şubesi`],
  ] as const) {
    await menu(page, "Müşteriler");
    await tab(page, list);
    await content.getByRole("searchbox").first().fill("Küçükosmanoğulları");
    await look(`list-${name.length}`, name);
    await openRow(page, new RegExp(name, "u"));
    await tab(page, /^Hesap dökümü/u);
    await expect(
      content.getByRole("table", { name: "Hesap dökümü" })
    ).toContainText("1.234.567,89");
    await look(`statement-${name.length}`, "1.234.567,89");
  }
  await menu(page, "Kasa");
  await tab(page, /hareketleri/u);
  await look("till", LONG);
  await tab(page, /^Faturalar/u);
  await look("invoices", NAME);
  await app.close();
  expect(found).toEqual([]);
});
