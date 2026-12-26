// What the eye catches in a full window and a unit test cannot: a dialog whose lines are cut, an
// order whose dish has no room for its name. On the sample, whose records hold lines of every kind.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  button,
  dialog,
  dish,
  leaveTo,
  menu,
  openRow,
  openTable,
  tab,
  table,
} from "./drive";
import { launchHost, passFirstStart, test } from "./launch";

/** A cell a value is written in is not narrower than this, but for a tick, a count or an hour. */
const NARROWEST = 60;

/** What is cut in the open dialog: a value wider than its box, a box out of what scrolls. */
const cutIn = (page: Page): Promise<string[]> =>
  dialog(page).evaluate((box, narrowest) => {
    const found: string[] = [];
    const frame = box.getBoundingClientRect();
    if (box.scrollWidth > box.clientWidth + 1) found.push("the dialog scrolls");
    const pen = document.createElement("canvas").getContext("2d")!;
    for (const table of box.querySelectorAll("table")) {
      let holder = table.parentElement!;
      while (
        holder !== box &&
        !/auto|scroll/.test(getComputedStyle(holder).overflowX)
      )
        holder = holder.parentElement!;
      const held = holder.getBoundingClientRect();
      if (held.right > frame.right + 1) found.push("the table leaves the box");
      // Its last columns would have to be looked for.
      if (table.getBoundingClientRect().width > held.width + 1)
        found.push("the table is wider than what holds it");
    }
    const fields = box.querySelectorAll<HTMLElement>(
      'td input:not([type="checkbox"]), td select, td [role="combobox"]'
    );
    for (const field of fields) {
      const style = getComputedStyle(field);
      const text =
        field instanceof HTMLInputElement
          ? field.value
          : field instanceof HTMLSelectElement
            ? (field.selectedOptions[0]?.textContent ?? "")
            : field.innerText;
      const name = `${field.getAttribute("aria-label") ?? field.tagName}: ${text}`;
      if (field.clientWidth < narrowest) found.push(`${name} is narrow`);
      const room =
        field.clientWidth -
        parseFloat(style.paddingInlineStart) -
        parseFloat(style.paddingInlineEnd);
      pen.font = style.font;
      if (pen.measureText(text.trim()).width > room + 1)
        found.push(`${name} is cut`);
    }
    return found;
  }, NARROWEST);

/** Its rows are drawn: a dialog of no lines proves nothing. */
const expectWhole = async (page: Page, name: string): Promise<void> => {
  const cells = dialog(page).locator("td input, td select, td [role=combobox]");
  await expect(cells.first(), name).toBeVisible();
  // Soft: one run names every dialog that is cut.
  expect.soft(await cutIn(page), name).toEqual([]);
};
const close = async (page: Page): Promise<void> => {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

/** The boxes of `css` whose words are wider than they are, unless they are cut with a hint. */
const cutTexts = (page: Page, css: string): Promise<string[]> =>
  page.locator(css).evaluateAll((all) =>
    all
      .filter(
        (each) =>
          // An icon or an empty place has no words to cut.
          each.textContent.trim() !== "" &&
          each.scrollWidth > each.clientWidth + 1 &&
          each.closest("[title]") === null
      )
      .map((each) => each.textContent)
  );

/** The tables whose name stands on two lines; the sample's are a word and a number. */
const brokenNames = (page: Page): Promise<string[]> =>
  page.locator(".restaurant-table > strong").evaluateAll((names) =>
    names
      .filter((name) => {
        const words = document.createRange();
        words.selectNodeContents(name);
        const lines = [...words.getClientRects()].map(({ top }) => top);
        return new Set(lines).size > 1;
      })
      .map(({ textContent }) => textContent)
  );

for (const size of [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
])
  test(`nothing written is cut in a window of ${String(size.width)}`, async () => {
    const { app, page } = await launchHost();
    await app.evaluate(
      ({ BrowserWindow }, { height, width }) =>
        BrowserWindow.getAllWindows()[0]?.setContentSize(width, height),
      size
    );
    await passFirstStart(page, { company: "Demir Lokantası", isSample: true });

    await test.step("a table, a dish and an order's line hold their words", async () => {
      await table(page, "Masa 10").waitFor();
      expect.soft(await brokenNames(page)).toEqual([]);
      await tab(page, /^Bahçe/);
      await table(page, "Bahçe 10").waitFor();
      expect.soft(await brokenNames(page)).toEqual([]);
      expect.soft(await cutTexts(page, ".restaurant-table *")).toEqual([]);
      await openTable(page, "Bahçe 1", /^Bahçe/);
      await dish(page, "Adana kebap").waitFor();
      expect.soft(await cutTexts(page, ".restaurant-product *")).toEqual([]);
      expect.soft(await cutTexts(page, ".restaurant-line *")).toEqual([]);
      // The order's buttons are in the window without scrolling to them.
      await expect(button(page, "Ödeme al")).toBeInViewport({ ratio: 1 });
    });

    await test.step("the lines of a record are read whole", async () => {
      await menu(page, "Menü");
      await tab(page, /^Seçenekler/);
      await openRow(page, /Yanına/);
      await expectWhole(page, "Yanına");
      await close(page);
      await button(page, "Malzemeleri: Yanına ek").click();
      expect.soft(await cutIn(page), "Malzemeleri: Yanına ek").toEqual([]);
      await close(page);
      await tab(page, /^Reçeteler/);
      await openRow(page, /Adana kebap/);
      await tab(page, /^Reçete/);
      await button(page, /^Düzenle: /).click();
      await dialog(page).getByRole("textbox").first().waitFor();
      expect.soft(await cutIn(page), "Reçete").toEqual([]);
      await close(page);
      await leaveTo(page, "Kasa");
      await tab(page, /^Kart alacakları/);
      await button(page, "Bankaya yattı: Kart").click();
      expect.soft(await cutIn(page), "Bankaya yattı").toEqual([]);
      await close(page);
    });
    await app.close();
  });
