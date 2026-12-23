// Starts the built host as every end-to-end test does: Turkish and Istanbul's time on every
// computer (qa 3.9), a data folder of its own, the system's keychain left alone.
import { join } from "node:path";

import {
  keepQaFolders,
  QA_LAUNCH_ARGS,
  qaFolder,
  qaLaunchEnv,
} from "@handijitcom/qa";
import { _electron, test as base } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

const HOST = join(import.meta.dirname, "..");

/** The kinds of business of the first step, with the page each opens on. */
export const KINDS = {
  restaurant: { label: "Restoran", start: "Masalar" },
  cafe: { label: "Kafe", start: "Satış" },
  fast_food: { label: "Fast food", start: "Satış" },
} as const;
export type Kind = keyof typeof KINDS;

/** Every test's: the data of one that fell is kept with its results, the rest goes with the run. */
export const test = base.extend<{ kept: undefined }>({
  kept: [
    async ({}, use, info) => {
      await use(undefined);
      if (info.status !== info.expectedStatus) keepQaFolders(info.outputDir);
    },
    { auto: true },
  ],
});

/** Starts it on a new data folder, or again on `folder` with other switches. */
export const launchHost = async ({
  folder = qaFolder("qa-"),
  switches = [],
  isOffline = false,
}: {
  readonly folder?: string;
  readonly switches?: readonly string[];
  /** The computer has no internet (S14): every request of the program fails. */
  readonly isOffline?: boolean;
} = {}): Promise<{
  app: ElectronApplication;
  page: Page;
  folder: string;
}> => {
  const app = await _electron.launch({
    args: [
      ...QA_LAUNCH_ARGS,
      HOST,
      "--use-mock-keychain",
      `--handijit-app-data=${folder}`,
      ...switches,
    ],
    env: qaLaunchEnv(),
    // A host that throws at load never opens a window: say so soon.
    timeout: 30_000,
  });
  if (isOffline)
    await app.evaluate(({ session }) => {
      session.defaultSession.enableNetworkEmulation({ offline: true });
    });
  return { app, page: await app.firstWindow(), folder };
};

const started = (page: Page, kind: Kind): Promise<void> =>
  page.getByRole("heading", { name: KINDS[kind].start }).first().waitFor();

/**
 * The program read-only (ORTAK section 11): the first start, then again on the same data with a
 * revoked license, which only a local build can be opened with.
 */
export const launchReadOnlyHost = async (
  company: string,
  kind: Kind = "restaurant"
): Promise<{ app: ElectronApplication; page: Page }> => {
  const first = await launchHost();
  await passFirstStart(first.page, { company, isSample: true, kind });
  await first.app.close();
  const again = await launchHost({
    folder: first.folder,
    switches: ["--handijit-license=revoked"],
  });
  await started(again.page, kind);
  return again;
};

/** The first start: the kind of business, its name, then the sample or an empty program. */
export const passFirstStart = async (
  page: Page,
  {
    company,
    isSample,
    kind = "restaurant",
  }: {
    readonly company: string;
    readonly isSample: boolean;
    readonly kind?: Kind;
  }
): Promise<void> => {
  await page.getByText(KINDS[kind].label, { exact: true }).first().click();
  await page.getByRole("button", { name: "İleri" }).click();
  await page.getByRole("textbox", { name: /Firma adı/ }).fill(company);
  await page.getByRole("button", { name: "İleri" }).click();
  await page
    .getByText(isSample ? "Örnek veriyle başla" : "Boş başla", { exact: true })
    .click();
  await page.getByRole("button", { name: /Bitir|Başla/ }).click();
  // The general tour is offered once (TASARIM section 11); the QA gates run every tour. The sample's
  // week is written first.
  await page
    .getByRole("button", { name: "Sonra", exact: true })
    .click({ timeout: 60_000 });
  // The keys do nothing while a dialog is open, and it takes a moment to close.
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await started(page, kind);
};
