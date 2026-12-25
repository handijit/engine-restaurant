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
