import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type {
  DrawerSettings,
  PrinterSettings,
  StationPrinter,
} from "@handijitcom/engine-restaurant";
import {
  KITCHEN_WINDOW,
  OUTPUT,
  SETTING,
} from "@handijitcom/engine-restaurant";
import type { Handlers } from "@handijitcom/electron/main";
import { EscPosBuilder } from "@handijitcom/print";
import {
  listSystemPrinters,
  PRINT_WINDOW_OPTIONS,
  printHtmlSilently,
} from "@handijitcom/print/electron";
import { sendRaw } from "@handijitcom/print/node";
import { BrowserWindow } from "electron";
import { z } from "zod";

/** What the main process does for the page: the kitchen's slips, the till's printer and drawer. */
const PRINTING_CONTRACT = {
  invoke: {
    "hardware:printers": {
      output: z.array(z.object({ name: z.string(), displayName: z.string() })),
    },
    // Prints the slips an operation wrote, each on its station's printer.
    "hardware:slips": {
      input: z.object({ tickets: z.array(z.string()).max(500) }),
      output: z.object({
        /** The stations whose slip came out of the backup printer. */
        onBackup: z.array(z.string()),
        /** The stations whose slip no printer took. */
        failed: z.array(z.string()),
      }),
    },
    // Prints a paper of the till on its own printer; without one the page shows it instead.
    "hardware:receipt": {
      input: z.object({ output: z.string().max(60), record: z.string() }),
      output: z.object({
        hasPrinter: z.boolean(),
        error: z.string().nullable(),
      }),
    },
    // Opens the drawer, when there is one.
    "hardware:drawer": {
      output: z.object({ error: z.string().nullable() }),
    },
    // Puts the kitchen's screen in a window of its own, or brings that window forward.
    "hardware:kitchen-window": {
      output: z.object({ isOpen: z.boolean() }),
    },
  },
  events: {},
} as const;

type Extension = NonNullable<ProgramOptions["extension"]>;
type Job = StationPrinter & {
  readonly ticket: string;
  readonly station: string;
};
type Slip = { readonly html: string; readonly widthMm: number };

const NOT_PRINTED = "Yazıcı yanıt vermedi.";
const RECEIPT_FAILED =
  "Fiş basılamadı. Kasa yazıcısını kontrol edip yeniden yazdırın.";
const DRAWER_FAILED =
  "Çekmece açılamadı. Fiş yazıcısının açık ve bağlı olduğunu kontrol edin.";

const printingHandlers = ({
  data,
  openWindow,
  window,
}: Pick<
  Parameters<Extension["handlers"]>[0],
  "data" | "openWindow" | "window"
>): Handlers<typeof PRINTING_CONTRACT> => {
  const ask = async <T>(channel: string, input: unknown): Promise<T> =>
    (
      (await data.request({
        type: "op",
        channel,
        input,
        actorId: null,
      })) as { value: T }
    ).value;
  const settingOf = async <T>(key: string): Promise<T> =>
    (
      await ask<Readonly<Record<string, { readonly value: T }>>>(
        "core.settings.get",
        { keys: [key] }
      )
    )[key]?.value as T;
  const printRoll = async (
    item: {
      readonly output: string;
      readonly record: string;
      readonly layout: string;
    },
    deviceName: string,
    copies = 1
  ): Promise<void> => {
    const { html, widthMm } = await ask<Slip>("outputs.render", item);
    for (let copy = 0; copy < copies; copy += 1)
      await printHtmlSilently(
        () => new BrowserWindow(PRINT_WINDOW_OPTIONS) as never,
        { html, widthMm, heightMm: "content", deviceName }
      );
  };
  /** Whether a printer took every copy of a slip. */
  const isPrinted = async (
    { copies, paper, ticket }: Job,
    deviceName: string
  ): Promise<boolean> => {
    try {
      await printRoll(
        { output: OUTPUT.kitchenTicket, record: ticket, layout: paper },
        deviceName,
        copies
      );
      return true;
    } catch {
      return false;
    }
  };
  return {
    "hardware:printers": async () =>
      (await listSystemPrinters(window().webContents)).map(
        ({ displayName, name }) => ({ name, displayName })
      ),
    "hardware:slips": async ({ tickets }) => {
      const onBackup: string[] = [];
      const failed: string[] = [];
      for (const job of await ask<readonly Job[]>("kitchen.print.jobs", {
        tickets,
      })) {
        const { backup, printer, station, ticket } = job;
        let used: string | null = printer;
        if (!(await isPrinted(job, printer))) {
          used =
            backup !== "" && (await isPrinted(job, backup)) ? backup : null;
          (used === null ? failed : onBackup).push(station);
        }
        await ask("kitchen.printed", {
          ticket,
          printer: used ?? printer,
          error: used === null ? NOT_PRINTED : null,
        });
      }
      return { onBackup, failed };
    },
    "hardware:receipt": async (item) => {
      const {
        receipt: { paper, printer },
      } = await settingOf<PrinterSettings>(SETTING.printers);
      if (printer === "") return { hasPrinter: false, error: null };
      try {
        await printRoll({ ...item, layout: paper }, printer);
        return { hasPrinter: true, error: null };
      } catch {
        return { hasPrinter: true, error: RECEIPT_FAILED };
      }
    },
    "hardware:drawer": async () => {
      const { host, port } = await settingOf<DrawerSettings>(SETTING.drawer);
      if (host === "") return { error: null };
      try {
        await sendRaw({
          host,
          port,
          data: new EscPosBuilder("pc857").drawerKick().build(),
        });
        return { error: null };
      } catch {
        return { error: DRAWER_FAILED };
      }
    },
    "hardware:kitchen-window": async () => ({
      isOpen: (await openWindow(KITCHEN_WINDOW)) !== null,
    }),
  };
};

/** The engine's own channels in main. */
const createRestaurantExtension = (): Extension => ({
  contract: PRINTING_CONTRACT,
  handlers: (context) => printingHandlers(context) as never,
});

export { createRestaurantExtension, PRINTING_CONTRACT, printingHandlers };
