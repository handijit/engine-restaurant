import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { openVenue } from "../support/restaurant";
import { click, fill, openProgram } from "../support/screen";

const pick = async (label: RegExp, option: string): Promise<void> => {
  const [box] = await screen.findAllByRole("combobox", { name: label });
  fireEvent.click(box as HTMLElement);
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

it("prints a slip again that no printer took", async () => {
  const venue = openVenue();
  const station = venue.rows("kitchen.station")[0];
  const { id } = venue.product("Pide", 15_000, { station: station?.id });
  const { order } = venue.call<{ order: { id: string } }>("orders.line.add", {
    order: null,
    line: { product: id },
  });
  const { tickets } = venue.call<{ tickets: string[] }>("orders.send", {
    order: order.id,
  });
  const printed = (error: string | null) =>
    venue.call("kitchen.printed", {
      ticket: tickets[0],
      printer: "epson",
      error,
    });
  printed("Yazıcı yanıt vermedi.");
  // Longer in the kitchen than its place's target.
  venue.at("2026-12-22T12:41");
  const slips = vi.fn(() => {
    printed(null);
    return { onBackup: [], failed: [] };
  });
  await openProgram("Satış", { venue, slips });
  await click("Mutfak ekranı");
  expect(await screen.findByText("40 dk, gecikti")).toBeTruthy();
  expect(screen.getByText(/Basılamayan fiş: Sipariş 1/)).toBeTruthy();
  await click("Yeniden bas");
  await waitFor(() => expect(screen.queryByText(/Basılamayan/)).toBeNull());
  expect(slips).toHaveBeenCalledWith(tickets);
});

it("chooses the till's printer and each place's with its backup", async () => {
  const venue = openVenue();
  venue.save("floor.hall", { name: "Salon" });
  await openProgram("Ayarlar", { venue });
  await screen.findByText("Mutfak yazıcısı");
  await pick(/^Yazıcı/, "Epson TM-T20");
  const boxes = screen.getAllByRole("combobox", { name: /^Yazıcı/ });
  fireEvent.click(boxes.at(-1) as HTMLElement);
  fireEvent.click(await screen.findByRole("option", { name: "Xprinter 80" }));
  await pick(/^Yedek yazıcı/, "Epson TM-T20");
  const [own] = await screen.findAllByRole("checkbox", {
    name: "Sipariş türüne göre ayrı yazıcı kullan",
  });
  fireEvent.click(own as HTMLElement);
  await pick(/^Paket servis siparişleri/, "Xprinter 80");
  await fill("Yazıcının ağ adresi", "192.168.1.50");
  const saves = screen.getAllByRole("button", { name: "Kaydet" });
  fireEvent.click(
    saves.find((button) => !button.hasAttribute("disabled")) as HTMLElement
  );
  await screen.findByText("Cihazlar kaydedildi.");
  const [row] = venue.read<{ value_json: string }>(
    "SELECT value_json FROM restaurant_setting WHERE key = 'devices.printers'"
  );
  expect(JSON.parse(row?.value_json ?? "{}")).toMatchObject({
    receipt: { printer: "epson" },
    stations: {
      [venue.rows("kitchen.station")[0]?.id as string]: {
        byKind: { delivery: "xprinter" },
      },
    },
  });
  expect(
    venue.read(
      "SELECT value_json FROM restaurant_setting WHERE key = 'devices.drawer'"
    )
  ).toEqual([{ value_json: '{"host":"192.168.1.50","port":9100}' }]);

  fireEvent.click(screen.getByRole("link", { name: "Masalar" }));
  fireEvent.click(await screen.findByRole("tab", { name: "Kurallar" }));
  expect(await screen.findByText("Masa süresi")).toBeTruthy();
});

it("opens its own window for the second monitor", async () => {
  const kitchen = vi
    .fn()
    .mockReturnValueOnce({ isOpen: true })
    .mockReturnValueOnce({ isOpen: false })
    .mockImplementationOnce(() => {
      throw new Error("no window");
    });
  await openProgram("Satış", { kitchen });
  await click("Mutfak ekranı");
  await click("Ayrı pencerede aç");
  await screen.findByText(/ayrı pencerede açıldı/);
  await click("Ayrı pencerede aç");
  await screen.findByText(/lisans anahtarı girildikten sonra/);
  await click("Ayrı pencerede aç");
  await waitFor(() => expect(kitchen).toHaveBeenCalledTimes(3));
});

it("is the same screen in that window, without the menu", async () => {
  const venue = openVenue();
  const station = venue.rows("kitchen.station")[0];
  const { id } = venue.product("Pide", 15_000, { station: station?.id });
  const { order } = venue.call<{ order: { id: string } }>("orders.line.add", {
    order: null,
    line: { product: id },
  });
  venue.call("orders.send", { order: order.id });
  await openProgram("Mutfak ekranı", { venue, path: "/mutfak" });
  expect(screen.queryByRole("link", { name: "Satış" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Ayrı pencerede aç" })
  ).toBeNull();
  await click("Hazır: Pide");
  await screen.findByRole("button", { name: "Servis edildi: Pide" });
});

it("keeps the last dish marked alone in sight, so no message lies over the next button", async () => {
  const venue = openVenue();
  const station = venue.rows("kitchen.station")[0]?.id;
  const add = (name: string, order: string | null): string =>
    venue.call<{ order: { id: string } }>("orders.line.add", {
      order,
      line: { product: venue.product(name, 15_000, { station }).id },
    }).order.id;
  const order = add("Pide", null);
  add("Lahmacun", order);
  venue.call("orders.send", { order });
  await openProgram("Mutfak ekranı", { venue, path: "/mutfak" });
  await click("Hazır: Pide");
  await screen.findByText("Hazır: Pide.");
  await click("Hazır: Lahmacun");
  await screen.findByText("Hazır: Lahmacun.");
  expect(screen.queryByText("Hazır: Pide.")).toBeNull();
  await click("Geri al");
  await screen.findByRole("button", { name: "Hazır: Lahmacun" });
  // One marked before the last is put right on its own row.
  await click("Hazır değil: Pide");
  await screen.findByRole("button", { name: "Hazır: Pide" });
  expect(
    screen.queryByRole("button", { name: "Hazır değil: Pide" })
  ).toBeNull();
});

it("shows at the till at once what the kitchen's window marked ready", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  const station = venue.rows("kitchen.station")[0];
  venue.product("Pide", 15_000, { station: station?.id });
  const told: (() => void)[] = [];
  await openProgram("Masalar", {
    venue,
    heard: (given) => {
      told.push(given);
    },
  });
  await click(/^Masa 1/);
  await click(/^Pide/);
  await click("Mutfağa gönder");
  await screen.findByText("Hazırlanıyor");
  venue.call("kitchen.mark", {
    lines: venue
      .read<{ id: string }>("SELECT id FROM restaurant_order_line")
      .map(({ id }) => id),
    status: "ready",
  });
  act(() => {
    for (const tell of told) tell();
  });
  await screen.findByText("Hazır");
});
