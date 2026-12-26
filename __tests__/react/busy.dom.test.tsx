// A button that writes says so from the press until its answer, and takes no second press.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { openVenue } from "../support/restaurant";
import type { Venue } from "../support/restaurant";
import { openProgram, tab } from "../support/screen";

/** The program with the answers of `channels` kept back until `answer` lets the oldest go. */
const slow = async (
  menu: string,
  venue: Venue,
  channels: readonly string[]
) => {
  const waiting: (() => void)[] = [];
  const asked: string[] = [];
  let isSlow = false;
  await openProgram(menu, {
    venue,
    until: (channel) => {
      if (!isSlow || !channels.includes(channel)) return undefined;
      asked.push(channel);
      return new Promise((resolve) => {
        waiting.push(resolve);
      });
    },
  });
  const answer = async (): Promise<void> => {
    await waitFor(() => expect(waiting).toHaveLength(1));
    await act(async () => {
      waiting.shift()?.();
      await Promise.resolve();
    });
  };
  return {
    answer,
    asked,
    slowDown: () => {
      isSlow = true;
    },
  };
};
const button = (name: string): HTMLElement =>
  screen.getByRole("button", { name });
const isBusy = (name: string): boolean =>
  button(name).getAttribute("aria-busy") === "true";

it("shows a removal on the pressed row alone until all of it is answered", async () => {
  const venue = openVenue();
  const { answer, asked, slowDown } = await slow("Kasa", venue, [
    "core.undo.peek",
    "treasury.tender:remove",
  ]);
  await tab("Ödeme türleri");
  await screen.findByRole("button", { name: "Sil: Kart" });
  slowDown();
  fireEvent.click(button("Sil: Kart"));
  // At the press itself, before anything answers.
  expect(isBusy("Sil: Kart")).toBe(true);
  expect(isBusy("Sil: Havale / EFT")).toBe(false);
  fireEvent.click(button("Sil: Kart"));
  await answer();
  await answer();
  // The step it can be taken back by is still read.
  await waitFor(() => expect(asked).toHaveLength(3));
  expect(isBusy("Sil: Kart")).toBe(true);
  fireEvent.click(button("Sil: Kart"));
  await answer();
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Sil: Kart" })).toBeNull()
  );
  expect(asked).toEqual([
    "core.undo.peek",
    "treasury.tender:remove",
    "core.undo.peek",
  ]);
  expect(await screen.findByText("Kart silindi.")).toBeTruthy();
});

it("is free again when the write is refused", async () => {
  const venue = openVenue();
  const { answer, slowDown } = await slow("Kasa", venue, [
    "treasury.tender:remove",
  ]);
  await tab("Ödeme türleri");
  await screen.findByRole("button", { name: "Sil: Nakit" });
  slowDown();
  fireEvent.click(button("Sil: Nakit"));
  expect(isBusy("Sil: Nakit")).toBe(true);
  await answer();
  expect(await screen.findByText(/Nakit ödeme türü silinmez/)).toBeTruthy();
  await waitFor(() => expect(isBusy("Sil: Nakit")).toBe(false));
});

/** An order of one dish on a table, on the screen; then `channel` answers late. */
const openOrder = async (channel: string) => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Ayran", 3_000);
  const { answer, asked, slowDown } = await slow("Masalar", venue, [channel]);
  fireEvent.click(await screen.findByRole("button", { name: /^Masa 1/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^Ayran/ }));
  await screen.findByRole("button", { name: "Hesap yazdır" });
  slowDown();
  return { answer, asked };
};

it("prints one bill for two presses, by the button or its key", async () => {
  const { answer, asked } = await openOrder("billing.bill");
  fireEvent.click(button("Hesap yazdır"));
  expect(isBusy("Hesap yazdır")).toBe(true);
  fireEvent.click(button("Hesap yazdır"));
  fireEvent.keyDown(document.body, { key: "F8" });
  await answer();
  await waitFor(() => expect(isBusy("Hesap yazdır")).toBe(false));
  expect(asked).toHaveLength(1);

  fireEvent.keyDown(document.body, { key: "F8" });
  expect(isBusy("Hesap yazdır")).toBe(true);
  await answer();
  await waitFor(() => expect(isBusy("Hesap yazdır")).toBe(false));
  expect(asked).toHaveLength(2);
});

it("shows what quick presses come to before anything answers", async () => {
  const { answer } = await openOrder("orders.line.change");
  const line = button("Artır: Ayran").parentElement as HTMLElement;
  fireEvent.click(button("Artır: Ayran"));
  fireEvent.click(button("Artır: Ayran"));
  expect(line.textContent).toBe("3");
  await answer();
  expect(line.textContent).toBe("3");
  await answer();
  await waitFor(() => expect(line.textContent).toBe("3"));
});

it("marks a dish pressed and not yet on the order", async () => {
  const { answer } = await openOrder("orders.line.add");
  const dish = screen.getByRole("button", { name: /^Ayran/ });
  fireEvent.click(dish);
  expect(dish.dataset["adding"]).toBe("true");
  await answer();
  await waitFor(() => expect(dish.dataset["adding"]).toBe("false"));
});

it("turns ⋯ until the chosen action answers, and takes no other", async () => {
  const { answer, asked } = await openOrder("orders.line.drop");
  const more = button("İşlemler: Ayran");
  fireEvent.click(more);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Sil" }));
  expect(more.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(more);
  const again = screen.queryByRole("menuitem", { name: "Sil" });
  if (again !== null) fireEvent.click(again);
  await answer();
  expect(await screen.findByText("Ayran silindi.")).toBeTruthy();
  expect(asked).toHaveLength(1);
});
