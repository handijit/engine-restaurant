import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { click, openProgram } from "../support/screen";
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

it("lists ten of what waits and brings the rest when asked", async () => {
  const place = shop({ at: "2026-12-10T12:00" });
  for (let index = 1; index <= 15; index += 1)
    owe(
      place,
      place.customer(`Borçlu ${String(index)}`, "0532 111 22 33").id,
      100 + index,
      "2026-12-10"
    );
  place.at("2026-12-15T12:00");
  await openProgram("Bugün", { venue: place });
  const list = within(
    await screen.findByRole("region", { name: "Bekleyenler" })
  );
  // The day still open stands before the debts.
  await list.findByText("Gün sonu yapılmadı");
  expect(list.getAllByRole("listitem")).toHaveLength(10);
  await click("Daha fazla göster");
  expect(list.getAllByRole("listitem")).toHaveLength(16);
  expect(list.getAllByText("Vadesi geçti")).toHaveLength(15);
  expect(list.queryByRole("button", { name: "Daha fazla göster" })).toBeNull();
});

it("starts the statement with what was owed before its first day", async () => {
  const place = shop({ at: "2026-12-10T12:00" });
  owe(place, place.customer(LATE).id, 500, "2026-12-10");
  place.at("2027-01-15T12:00");
  vi.setSystemTime(new Date("2027-01-15T12:00:00+03:00"));
  await openProgram("Müşteriler", { venue: place });
  fireEvent.click(await screen.findByText(LATE));
  fireEvent.click(await screen.findByRole("tab", { name: "Hesap dökümü" }));
  const carried = (await screen.findByText("Önceki dönemden devreden")).closest(
    "tr"
  ) as HTMLElement;
  expect(words(carried)).toContain("500,00 TL borçlu");
});
