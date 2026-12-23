import { fireEvent, screen, waitFor } from "@testing-library/react";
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
