import {
  PRINTING_CONTRACT,
  printingHandlers,
} from "@handijitcom/engine-restaurant/main";
import { RESTAURANT_PRELOAD_CHANNELS } from "@handijitcom/engine-restaurant/preload";
import { printHtmlSilently } from "@handijitcom/print/electron";
import { sendRaw } from "@handijitcom/print/node";
import { beforeEach, expect, it, vi } from "vitest";

import { openVenue } from "../support/restaurant";
import type { Venue } from "../support/restaurant";

vi.mock("@handijitcom/print/electron", async (load) => ({
  ...(await load<object>()),
  printHtmlSilently: vi.fn(),
}));

vi.mock("@handijitcom/print/node", async (load) => ({
  ...(await load<object>()),
  sendRaw: vi.fn(),
}));

const EVENT = undefined as never;
const openWindow = vi.fn();
const handlersOf = (venue: Venue) =>
  printingHandlers({
    openWindow,
    data: {
      request: ({ channel, input }: { channel: string; input: unknown }) =>
        Promise.resolve(venue.answer(channel, input)),
    } as never,
    window: () =>
      ({
        webContents: {
          getPrintersAsync: () =>
            Promise.resolve([
              { name: "mutfak", displayName: "", description: "" },
            ]),
        },
      }) as never,
  });

/** An order of one dish sent to the kitchen, whose slip two printers may take. */
const sent = (backup: string) => {
  const venue = openVenue();
  const station = venue
    .rows("kitchen.station")
    .find((row) => row["name"] === "Mutfak");
  venue.call("core.settings.save", {
    key: "devices.printers",
    value: {
      receipt: { printer: "", paper: "receipt-80" },
      stations: {
        [station?.id ?? ""]: {
          printer: "mutfak",
          backup,
          paper: "receipt-58",
          copies: 2,
        },
      },
    },
  });
  const { id } = venue.product("Pide", 15_000, { station: station?.id });
  const { order } = venue.call<{ order: { id: string } }>("orders.line.add", {
    order: null,
    line: { product: id },
  });
  const { tickets } = venue.call<{ tickets: string[] }>("orders.send", {
    order: order.id,
  });
  return { venue, tickets, print: handlersOf(venue)["hardware:slips"] };
};

beforeEach(() => {
  vi.mocked(printHtmlSilently)
    .mockReset()
    .mockImplementation((open) => {
      open();
      return Promise.resolve();
    });
  vi.mocked(sendRaw).mockReset().mockResolvedValue();
});

it("names the same channels in the contract and the preload", () => {
  expect(Object.keys(RESTAURANT_PRELOAD_CHANNELS.invoke)).toEqual(
    Object.keys(PRINTING_CONTRACT.invoke)
  );
});

it("lists the computer's printers by the name to show", async () => {
  expect(
    await handlersOf(openVenue())["hardware:printers"](undefined, EVENT)
  ).toEqual([{ name: "mutfak", displayName: "mutfak" }]);
});

it("prints every copy on the station's printer, on its paper", async () => {
  const { print, tickets, venue } = sent("");
  expect(await print({ tickets }, EVENT)).toEqual({ onBackup: [], failed: [] });
  expect(printHtmlSilently).toHaveBeenCalledTimes(2);
  expect(vi.mocked(printHtmlSilently).mock.calls[0]?.[1]).toMatchObject({
    deviceName: "mutfak",
    widthMm: 58,
    heightMm: "content",
  });
  expect(venue.call("kitchen.unprinted")).toEqual([]);
});

it("goes to the backup printer when the first one does not answer", async () => {
  const { print, tickets, venue } = sent("bar");
  vi.mocked(printHtmlSilently).mockRejectedValueOnce(new Error("offline"));
  expect(await print({ tickets }, EVENT)).toEqual({
    onBackup: ["Mutfak"],
    failed: [],
  });
  expect(
    venue.read("SELECT printer, print_error FROM restaurant_kitchen_ticket")
  ).toEqual([{ printer: "bar", print_error: "" }]);
});

it("keeps a slip no printer took, until it comes out", async () => {
  const { print, tickets, venue } = sent("bar");
  vi.mocked(printHtmlSilently).mockRejectedValue(new Error("offline"));
  expect(await print({ tickets }, EVENT)).toEqual({
    onBackup: [],
    failed: ["Mutfak"],
  });
  expect(venue.call("kitchen.unprinted")).toMatchObject([
    { station: "Mutfak", error: "Yazıcı yanıt vermedi." },
  ]);
  vi.mocked(printHtmlSilently).mockReset().mockResolvedValue();
  vi.mocked(sendRaw).mockReset().mockResolvedValue();
  await print({ tickets }, EVENT);
  expect(venue.call("kitchen.unprinted")).toEqual([]);
});

it("prints a paper of the till on its printer, and says when there is none or it is off", async () => {
  const { venue } = sent("");
  const print = handlersOf(venue)["hardware:receipt"];
  const [order] = venue.read<{ id: string }>("SELECT id FROM restaurant_order");
  const { bill } = venue.call<{ bill: string }>("billing.bill", {
    order: order?.id,
  });
  const item = { output: "bill", record: bill };
  expect(await print(item, EVENT)).toEqual({ hasPrinter: false, error: null });
  expect(printHtmlSilently).not.toHaveBeenCalled();
  venue.call("core.settings.save", {
    key: "devices.printers",
    version: 1,
    value: {
      receipt: { printer: "kasa", paper: "receipt-58" },
      stations: {},
    },
  });
  expect(await print(item, EVENT)).toEqual({ hasPrinter: true, error: null });
  expect(vi.mocked(printHtmlSilently).mock.calls[0]?.[1]).toMatchObject({
    deviceName: "kasa",
    widthMm: 58,
  });
  vi.mocked(printHtmlSilently).mockRejectedValueOnce(new Error("offline"));
  expect((await print(item, EVENT)).error).toMatch(/Fiş basılamadı/);
});

it("opens the drawer on the printer's address, when there is one", async () => {
  const venue = openVenue();
  const open = handlersOf(venue)["hardware:drawer"];
  expect(await open(undefined, EVENT)).toEqual({ error: null });
  expect(sendRaw).not.toHaveBeenCalled();
  venue.call("core.settings.save", {
    key: "devices.drawer",
    value: { host: "192.168.1.50", port: 9_100 },
  });
  expect(await open(undefined, EVENT)).toEqual({ error: null });
  expect(vi.mocked(sendRaw).mock.calls[0]?.[0]).toMatchObject({
    host: "192.168.1.50",
    port: 9_100,
  });
  vi.mocked(sendRaw).mockRejectedValueOnce(new Error("offline"));
  expect((await open(undefined, EVENT)).error).toMatch(/Çekmece açılamadı/);
});

it("opens the kitchen's screen in a window of its own, once the program is ready", async () => {
  const open = handlersOf(openVenue())["hardware:kitchen-window"];
  openWindow.mockResolvedValueOnce({}).mockResolvedValueOnce(null);
  expect(await open(undefined, EVENT)).toEqual({ isOpen: true });
  expect(openWindow).toHaveBeenCalledWith({
    id: "kitchen",
    path: "/mutfak",
    title: "Mutfak ekranı",
  });
  expect(await open(undefined, EVENT)).toEqual({ isOpen: false });
});
