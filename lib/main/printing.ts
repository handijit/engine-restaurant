import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { StationPrinter } from "@handijitcom/engine-restaurant";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import type { Handlers } from "@handijitcom/electron/main";
import {
  listSystemPrinters,
  PRINT_WINDOW_OPTIONS,
  printHtmlSilently,
} from "@handijitcom/print/electron";
import { BrowserWindow } from "electron";
import { z } from "zod";

/** What the main process does for the page: the printers in sight and the kitchen's slips. */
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

const printingHandlers = ({
  data,
  window,
}: Pick<Parameters<Extension["handlers"]>[0], "data" | "window">): Handlers<
  typeof PRINTING_CONTRACT
> => {
  const ask = async <T>(channel: string, input: unknown): Promise<T> =>
    (
      (await data.request({
        type: "op",
        channel,
        input,
        actorId: null,
      })) as { value: T }
    ).value;
  /** Whether a printer took every copy of a slip. */
  const isPrinted = async (
    { copies, paper, ticket }: Job,
    deviceName: string
  ): Promise<boolean> => {
    try {
      const { html, widthMm } = await ask<Slip>("outputs.render", {
        output: OUTPUT.kitchenTicket,
        record: ticket,
        layout: paper,
      });
      for (let copy = 0; copy < copies; copy += 1)
        await printHtmlSilently(
          () => new BrowserWindow(PRINT_WINDOW_OPTIONS) as never,
          { html, widthMm, heightMm: "content", deviceName }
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
  };
};

/** The engine's own channels in main. */
const createRestaurantExtension = (): Extension => ({
  contract: PRINTING_CONTRACT,
  handlers: (context) => printingHandlers(context) as never,
});

export { createRestaurantExtension, PRINTING_CONTRACT, printingHandlers };
