// The engine's screens over a real file: the page, the frame and the data process, without
// Electron (host/ drives the built program).
import { wireRows } from "@handijitcom/data";
import { defineRestaurantProgram } from "@handijitcom/engine-restaurant";
import { RestaurantProgram } from "@handijitcom/engine-restaurant/react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import { openVenue } from "./restaurant";
import type { Venue } from "./restaurant";

const PROGRAM = defineRestaurantProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

const LICENSE = {
  status: "active",
  holder: null,
  keyLast4: null,
  expiresAt: null,
  daysLeft: null,
  lastCheckedAt: null,
  isLocal: true,
  activation: { pending: false, error: null },
};
const UPDATE = {
  status: "idle",
  revision: 1,
  currentVersion: "0.1.0",
  policy: {
    verdict: "supported",
    latestVersion: null,
    minSupportedVersion: null,
    checkedAt: null,
  },
  checkedAt: null,
  isInstallPending: false,
};
/** What the window's own channels answer. */
const WINDOW: Readonly<Record<string, unknown>> = {
  "license:get-state": LICENSE,
  "update:get-state": UPDATE,
  "core-theme:get": { preference: "light", resolved: "light" },
};
/** The channels the preload exposes, each answered by `answer`. */
const channels = (answer: (channel: string) => unknown): object =>
  new Proxy(
    {},
    {
      get: (_target, channel) => answer(String(channel)),
      getOwnPropertyDescriptor: (_target, channel) => ({
        configurable: true,
        enumerable: true,
        value: answer(String(channel)),
      }),
    }
  );

/** The program open on a menu item over a real file; `sheet` is the file its imports are given. */
const openProgram = async (
  menu: string,
  {
    venue = openVenue(),
    sheet = [],
    printer = () => ({ printed: true, error: null }),
    slips = () => ({ onBackup: [], failed: [] }),
    till = () => ({ hasPrinter: true, error: null }),
    kitchen = () => ({ isOpen: true }),
    path = "/",
    heard = () => undefined,
    until: held,
  }: {
    readonly venue?: Venue;
    readonly sheet?: readonly (readonly string[])[];
    /** What the system's print dialog answers. */
    readonly printer?: () => { printed: boolean; error: string | null };
    /** What main says of the kitchen's slips it was given. */
    readonly slips?: (tickets: readonly string[]) => unknown;
    /** What main says when the kitchen's own window is asked for. */
    readonly kitchen?: () => unknown;
    /** The window's address: one beside the program's own has no menu. */
    readonly path?: string;
    /** Is given what tells the page that another window wrote. */
    readonly heard?: (tell: () => void) => void;
    /** What a channel's answer waits for; nothing: it answers at once. */
    readonly until?: (channel: string) => Promise<void> | undefined;
    /** What main says of a paper of the till ("drawer": of the drawer). */
    readonly till?: (output: string, record?: string) => unknown;
  } = {}
): Promise<Venue> => {
  venue.call("shell.firstRun.done");
  const bridge = {
    on: (event: string, listener: (payload: never) => void) => {
      if (event === "program:wrote" || event === "program:changed")
        heard(() => listener(null as never));
      return () => undefined;
    },
    invoke: (channel: string, input?: unknown): Promise<unknown> => {
      if (channel === "program:invoke") {
        const asked = input as { channel: string; input?: unknown };
        const answer = () => venue.answer(asked.channel, asked.input);
        return held?.(asked.channel)?.then(answer) ?? Promise.resolve(answer());
      }
      if (channel === "program:info")
        return Promise.resolve({
          version: "0.1.0",
          license: { status: "valid" },
          isReadOnly: false,
          platform: "win32",
        });
      if (channel === "encryption:state")
        return Promise.resolve({ status: "off" });
      if (channel === "outputs:render") {
        const [item] = (input as { items: unknown[] }).items;
        const { ok, value } = venue.answer("outputs.render", item) as {
          ok: boolean;
          value: object;
        };
        return Promise.resolve({
          document: ok ? value : null,
          error: ok ? null : "Belge hazırlanamadı.",
        });
      }
      if (channel === "document:preview")
        return Promise.resolve({ url: "about:blank" });
      if (channel === "backup:list") return Promise.resolve([]);
      if (channel === "backup:settings")
        return Promise.resolve({
          autoEnabled: true,
          keepAuto: 5,
          extraFolder: null,
          lastAutoAt: null,
          extraFolderError: null,
        });
      if (channel === "hardware:printers")
        return Promise.resolve([
          { name: "epson", displayName: "Epson TM-T20" },
          { name: "xprinter", displayName: "Xprinter 80" },
        ]);
      if (channel === "hardware:slips")
        return new Promise((resolve) => {
          resolve(slips((input as { tickets: string[] }).tickets));
        });
      if (channel === "hardware:receipt") {
        const { output, record } = input as { output: string; record: string };
        return Promise.resolve(till(output, record));
      }
      if (channel === "hardware:drawer") return Promise.resolve(till("drawer"));
      if (channel === "hardware:kitchen-window")
        return new Promise((resolve) => {
          resolve(kitchen());
        });
      if (channel === "document:print") return Promise.resolve(printer());
      if (channel === "document:save-pdf")
        return Promise.resolve({ fileName: "Belge.pdf", error: null });
      if (channel === "program:seen")
        return Promise.resolve(["first-run", "tour-offer"]);
      if (channel === "transfer:read-sheet")
        return Promise.resolve({
          fileName: "liste.xlsx",
          sheets: [{ name: "Liste", rows: wireRows(sheet) }],
          error: null,
        });
      return Promise.resolve(null);
    },
  };
  Object.assign(window, {
    desktop: {
      invoke: channels(
        (channel) => () => Promise.resolve(WINDOW[channel] ?? null)
      ),
      on: channels(() => () => () => undefined),
    },
  });
  window.history.replaceState(null, "", path);
  render(<RestaurantProgram program={PROGRAM} bridge={bridge} />);
  if (path === "/")
    fireEvent.click(await screen.findByRole("link", { name: menu }));
  await screen.findByRole("heading", { name: menu });
  return venue;
};

/** Presses the button of a name once it is there; an empty list repeats the page's own. */
const click = async (name: string | RegExp): Promise<void> => {
  const [button] = await screen.findAllByRole("button", { name });
  fireEvent.click(button as HTMLElement);
};
/** Presses "Geri al" in the message that says `done`. */
const takeBack = async (done: string): Promise<void> => {
  // Two writes may say the same: the newest message is the last write's.
  const message = (await screen.findAllByText(done))
    .at(-1)
    ?.closest("[role=status]");
  fireEvent.click(
    within(message as HTMLElement).getByRole("button", { name: "Geri al" })
  );
};
/** Writes into the field of a label. */
const fill = async (label: string | RegExp, value: string): Promise<void> => {
  const field = await screen.findByRole("textbox", { name: label });
  fireEvent.change(field, { target: { value } });
};

/** Presses a button of the open dialog, which closes. */
const submit = async (name: string): Promise<void> => {
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.click(await dialog.findByRole("button", { name }));
  await waitFor(() => {
    if (screen.queryByRole("dialog") !== null)
      throw new Error(`“${name}” left its dialog open.`);
  });
};
/** Opens a cell by its column and what it shows, and takes what is typed in it with Enter. */
const type = async (name: RegExp, value: string): Promise<void> => {
  await click(name);
  const box = document.activeElement as HTMLElement;
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: "Enter" });
};
const choose = async (
  box: string | RegExp,
  option: string | RegExp
): Promise<void> => {
  fireEvent.click(await screen.findByRole("combobox", { name: box }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const tab = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("tab", { name }));
};

export { choose, click, fill, openProgram, submit, tab, takeBack, type };
