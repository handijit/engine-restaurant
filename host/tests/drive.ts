// What every host test does: go to a menu item or a settings section, press, choose and read.
import { leaveTo as leave } from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { expect } from "@playwright/test";
import type { ElectronApplication, Locator, Page } from "@playwright/test";

/** Answers the system's file dialogs, which no test can click. */
export const answerDialogs = (
  app: ElectronApplication,
  paths: { open: string; save: string }
) =>
  app.evaluate(({ dialog }, { open, save }) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [open] });
    dialog.showSaveDialog = () =>
      Promise.resolve({ canceled: false, filePath: save });
  }, paths);

export const menu = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true }).first().click();
/** The same, leaving behind what an earlier press changed on the page: the program asks first. */
export const leaveTo = (page: Page, name: string): Promise<void> =>
  leave(page as unknown as QaPage, name);

export const settings = async (page: Page, section: string): Promise<void> => {
  await leaveTo(page, "Ayarlar");
  await page
    .getByRole("navigation", { name: "Ayar bölümleri" })
    .getByRole("button", { name: section, exact: true })
    .click();
};

/** Opens the record of the row with `text`, by its first cell: a link in another opens its own. */
export const openRow = (page: Page, text: RegExp | string): Promise<void> =>
  page
    .getByRole("row", { name: text })
    .first()
    .getByRole("cell")
    .first()
    .click();

export const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).first();
export const dialog = (page: Page) => page.getByRole("dialog").last();
export const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).first().click();
/** A menu's button, then what is chosen of it. */
export const pick = async (
  page: Page,
  of: RegExp | string,
  item: string
): Promise<void> => {
  await button(page, of).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};
export const more = (page: Page, name: string): Promise<void> =>
  pick(page, "Diğer işlemler", name);
export const chip = (scope: Page | Locator, name: RegExp | string) =>
  scope.getByRole("radio", { name }).first().click();
/** Opens a choice with the mouse and takes what is typed. */
export const choose = async (page: Page, field: Locator, text: string) => {
  await field.click();
  // As a fast hand does: Enter waits for the answer to what was typed. Keys with nothing between
  // them are a barcode reader's, whose code belongs to the screen and not to the box.
  await page.keyboard.type(text, { delay: 60 });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toHaveCount(0);
};
/** Opens a short list and takes one of it by its name. */
export const select = async (page: Page, field: Locator, name: string) => {
  await field.click();
  await page.getByRole("option", { name, exact: true }).click();
};
export const box = (scope: Page | Locator, name: RegExp | string) =>
  scope.getByRole("combobox", { name }).first();
export const field = (scope: Page | Locator, name: RegExp | string) =>
  scope.getByRole("textbox", { name }).first();
export const said = (page: Page, text: RegExp | string) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
export const at = (page: Page, name: RegExp | string) =>
  expect(page.getByRole("heading", { name }).first()).toBeVisible();
export const closed = (page: Page) =>
  expect(page.getByRole("dialog")).toHaveCount(0);

/** A table of the plan, by its name: of the tab that is open, as all that is read by its class. */
export const table = (page: Page, name: string): Locator =>
  page
    .locator(".restaurant-table")
    .filter({ has: page.getByText(name, { exact: true }), visible: true })
    .first();
/** A dish of the sale's grid. */
export const dish = (page: Page, name: string): Locator =>
  page
    .locator(".restaurant-product")
    .filter({ has: page.getByText(name, { exact: true }), visible: true })
    .first();
/** The order beside the dishes. */
export const order = (page: Page): Locator =>
  page.locator(".restaurant-order").filter({ visible: true }).first();
/** Opens a hall's table. */
export const openTable = async (
  page: Page,
  name: string,
  hall?: RegExp
): Promise<void> => {
  await menu(page, "Masalar");
  if (hall !== undefined) await tab(page, hall);
  await table(page, name).click();
  await at(page, name);
};
/** Adds a dish that asks something, as it stands. */
export const addAsked = async (page: Page, name: string): Promise<void> => {
  await dish(page, name).click();
  await button(dialog(page), "Ekle").click();
  await closed(page);
};

/** Chooses a contact by what is typed of the name. */
export const contact = (page: Page, name: string, of: RegExp = /^Müşteri/) =>
  choose(page, box(page, of), name);
/** Takes the open order's money as the dialog stands. */
export const takeMoney = async (page: Page): Promise<void> => {
  await button(page, "Ödeme al").click();
  await button(dialog(page), "Ödemeyi al").click();
  await closed(page);
};

/** Writes the count of the till 10 TL short of what should be in it: a difference, but not a far one. */
export const countedShort = async (page: Page): Promise<void> => {
  const due = await page
    .getByRole("term")
    .filter({ hasText: "Kasada olması gereken" })
    .locator("xpath=following-sibling::dd[1]")
    .filter({ visible: true })
    .first()
    .innerText();
  const lira = Number(due.replace(/[^\d,]/g, "").replace(",", "."));
  await field(page, /Sayılan/).fill((lira - 10).toFixed(2).replace(".", ","));
};
/** The page's tab above it, and the button that closes it. */
export const openTab = (page: Page, name: RegExp | string): Locator =>
  button(page.getByRole("navigation", { name: "Açık sekmeler" }), name);

/** What an invoice and an e-document need of the place itself. */
export const company = async (page: Page): Promise<void> => {
  await settings(page, "Firma");
  await field(page, /^Vergi (kimlik )?no|^VKN/).fill("1234567890");
  await field(page, /^Vergi dairesi/).fill("Kadıköy");
  await field(page, /^Adres/).fill("Moda Cad. 14");
  await field(page, /^İlçe/).fill("Kadıköy");
  await field(page, /^İl(?!çe)/).fill("İstanbul");
  await field(page, /^Telefon/).fill("0216 410 20 30");
  await field(page, /^E-posta/).fill("bilgi@lezzetduragi.com.tr");
  await button(page, "Kaydet").click();
  await said(page, "Firma bilgileri kaydedildi.");
};

export type Row = Readonly<Record<string, unknown>>;

/** Asks the program what its own screens ask; a refusal fails the test with its sentence. */
export const ask = async (
  page: Page,
  channel: string,
  input: object = {}
): Promise<Row> => {
  const answer = await page.evaluate(
    (asked) =>
      (
        window as unknown as {
          desktop: {
            invoke: Record<string, (request: unknown) => Promise<unknown>>;
          };
        }
      ).desktop.invoke["program:invoke"]?.(asked) as Promise<Row>,
    { channel, input }
  );
  if (answer["ok"] === false)
    throw new Error(`${channel}: ${JSON.stringify(answer)}`);
  return answer;
};
