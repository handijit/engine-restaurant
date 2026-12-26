import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { openProgram } from "../support/screen";
import { shop, TL } from "../support/shop";
import type { Shop } from "../support/shop";

const LATE = "Geciken Ayşe";
const PART = "Kısmen Burak";
const SOON = "Vadeli Cem";

const owe = (
  place: Shop,
  contact: string,
  price: number,
  dueOn: string
): void => {
  const { id } = place.call<{ order: { id: string } }>("orders.line.add", {
    order: null,
    open: { kind: "counter" },
    line: { product: place.product(`Yemek ${String(price)}`, price * TL).id },
  }).order;
  place.call("billing.pay", {
    order: id,
    payments: [{ tender: place.tender("credit"), amount: price * TL }],
    contactId: contact,
    dueOn,
  });
};
/** Three who owe, five days after the first payment days: all of it late, a part of it, none. */
const debtors = (): Shop => {
  const place = shop({ at: "2026-12-10T12:00" });
  const late = place.customer(LATE, "0532 111 22 30");
  const part = place.customer(PART, "0532 111 22 31");
  const soon = place.customer(SOON, "0532 111 22 32");
  owe(place, late.id, 500, "2026-12-10");
  owe(place, part.id, 300, "2026-12-10");
  owe(place, part.id, 700, "2027-01-10");
  owe(place, soon.id, 400, "2027-01-10");
  place.at("2026-12-15T12:00");
  return place;
};
/** The words of a place on the screen, an amount's hard space read as any other. */
const words = (element: HTMLElement): string =>
  element.textContent.replaceAll("\u00a0", " ");
const open = async (menu: string): Promise<void> => {
  fireEvent.click(screen.getByRole("link", { name: menu }));
  await screen.findByRole("heading", { name: menu });
};

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2026-12-15T12:00:00+03:00"),
  });
});
afterEach(() => {
  vi.useRealTimers();
});

it("says on Bugün how much of a debt is late, and for how long once", async () => {
  await openProgram("Bugün", { venue: debtors() });
  const row = async (name: string): Promise<string> =>
    words((await screen.findByText(name)).closest("li") as HTMLElement);
  expect(await row(LATE)).toContain("500,00 TL borç · 5 gün gecikti");
  const part = await row(PART);
  expect(part).toContain("1.000,00 TL borç, gecikmiş 300,00 TL (5 gün)");
  expect(part.match(/5 gün/gu)).toHaveLength(1);
  expect(screen.queryByText(SOON)).toBeNull();
});

it("says it so among the debtors and on each one's page", async () => {
  await openProgram("Müşteriler", { venue: debtors() });
  const said = [
    [LATE, ["500,00 TL borç · 5 gün gecikti"]],
    [PART, ["1.000,00 TL borç", "gecikmiş 300,00 TL (5 gün)"]],
    [SOON, ["400,00 TL borçlu"]],
  ] as const;
  for (const [name, parts] of said) {
    await open("Müşteriler");
    fireEvent.click(await screen.findByRole("tab", { name: "Borçlular" }));
    const row = await screen.findByRole("row", { name: new RegExp(name) });
    for (const part of parts) expect(words(row)).toContain(part);
    expect(words(row).includes("gecik")).toBe(name !== SOON);
    fireEvent.click(within(row).getByText(name));
    fireEvent.click(await screen.findByRole("tab", { name: "Özet" }));
    const card = (await screen.findByText("Hesap durumu")).closest(
      "section"
    ) as HTMLElement;
    await waitFor(() => {
      for (const part of parts) expect(words(card)).toContain(part);
    });
    expect(words(card).includes("gecik")).toBe(name !== SOON);
  }
});
