import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  choose,
  click,
  fill,
  openProgram,
  submit,
  takeBack,
} from "../support/screen";
import { KG, larder } from "../support/larder";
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

it("opens the statement on every day, and a range starts with what was owed before it", async () => {
  const place = shop({ at: "2023-12-10T12:00" });
  owe(place, place.customer(LATE).id, 500, "2023-12-10");
  place.at("2026-12-15T12:00");
  await openProgram("Müşteriler", { venue: place });
  fireEvent.click(await screen.findByText(LATE));
  fireEvent.click(await screen.findByRole("tab", { name: "Hesap dökümü" }));
  // Three years old, and there without a date being picked.
  const table = await screen.findByRole("table", { name: /Hesap dökümü/ });
  await within(table).findByText("10.12.2023");
  expect(screen.queryByText("Önceki dönemden devreden")).toBeNull();
  await choose("Dönem", "Bu yıl");
  const carried = (await screen.findByText("Önceki dönemden devreden")).closest(
    "tr"
  ) as HTMLElement;
  expect(words(carried)).toContain("500,00 TL borçlu");
  expect(within(table).queryByText("10.12.2023")).toBeNull();
});

it("shows an order, a payment and an invoice of three years ago as Kasa opens", async () => {
  const place = shop({ at: "2023-12-10T12:00" });
  const { id } = place.customer(LATE);
  owe(place, id, 500, "2023-12-10");
  place.call("billing.collect", {
    contact: id,
    amount: 200 * TL,
    tender: place.tender("cash"),
  });
  const [order] = place.call<{ rows: readonly { id: string }[] }>(
    "orders.list",
    {}
  ).rows;
  place.call("billing.invoice.draft", { order: order?.id, contact: id });
  place.at("2026-12-15T12:00");
  await openProgram("Kasa", { venue: place });
  for (const name of [/Adisyonlar/, "Kasa hareketleri", "Faturalar"]) {
    fireEvent.click(await screen.findByRole("tab", { name }));
    expect(await screen.findAllByText(/10\.12\.2023/)).not.toEqual([]);
    await screen.findByText(/^1 kayıt$/);
  }
});

it("writes a debt by hand, corrects it from its row and deletes it; each is taken back", async () => {
  const place = shop({ at: "2026-12-15T12:00" });
  const { id: contact } = place.customer(LATE);
  const balance = (): number =>
    place.call<{ balance: number }>("party.account.state", { contact }).balance;
  const owes = (amount: number): Promise<void> =>
    waitFor(() => {
      expect(balance()).toBe(amount * TL);
    });
  const amountOf = async (value: string): Promise<void> => {
    const box = within(await screen.findByRole("dialog")).getByRole("textbox", {
      name: /^Tutar/,
    });
    fireEvent.change(box, { target: { value } });
    fireEvent.blur(box);
  };
  /** Opens the debt from its row; the rows are drawn again after every change. */
  const openDebt = async (): Promise<void> => {
    await waitFor(() => {
      fireEvent.click(
        screen
          .getAllByRole("cell", { name: "Kırılan tabak" })
          .at(-1) as HTMLElement
      );
      screen.getByTestId("hand-debt");
    });
    await within(screen.getByTestId("hand-debt")).findByText("Kırılan tabak");
  };
  await openProgram("Müşteriler", { venue: place });
  fireEvent.click(await screen.findByText(LATE));
  fireEvent.click(await screen.findByRole("tab", { name: "Hesap dökümü" }));
  await click("Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name: "Borç yaz" }));
  await amountOf("1500");
  await fill(/^Açıklama/, "Kırılan tabak");
  await submit("Kaydet");
  await owes(1_500);

  await openDebt();
  fireEvent.click(
    within(screen.getByTestId("hand-debt")).getByRole("button", {
      name: "Düzelt",
    })
  );
  await screen.findByTestId("charge-dialog");
  await amountOf("1200");
  await submit("Kaydet");
  await owes(1_200);
  await screen.findByText("Borç düzeltildi.");
  // The first notice's "Geri al" would have deleted what was corrected since.
  expect(screen.queryByText(/borç yazıldı\./)).toBeNull();
  await takeBack("Borç düzeltildi.");
  await owes(1_500);

  await openDebt();
  fireEvent.click(
    within(screen.getByTestId("hand-debt")).getByRole("button", { name: "Sil" })
  );
  await owes(0);
  await takeBack("Borç silindi.");
  await owes(1_500);
  // It is said, and the page behind is read again.
  await screen.findByText("Geri alındı.");
  await waitFor(() => {
    const rows = within(
      screen.getByRole("table", { name: "Hesap dökümü" })
    ).getAllByRole("row", { name: /Kırılan tabak/ });
    expect(words(rows[0] as HTMLElement)).toContain("1.500,00 TL borçlu");
  });

  await openDebt();
  fireEvent.click(
    within(screen.getByTestId("hand-debt")).getByRole("button", {
      name: "Düzelt",
    })
  );
  await screen.findByTestId("charge-dialog");
  await amountOf("1400");
  await submit("Kaydet");
  await owes(1_400);
  await screen.findByText("Borç düzeltildi.");
  // Changed in another window before "Geri al" is pressed here.
  const { rows } = place.call<{
    rows: { document: string; documentId: string }[];
  }>("party.account.statement", { contact });
  place.call("party.charge.change", {
    charge: rows.find(({ document }) => document === "charge")?.documentId,
    amount: 1_700 * TL,
    date: "2026-12-15",
  });
  await takeBack("Borç düzeltildi.");
  await screen.findByText("Bu borç sonradan değişti; geri alınmadı.");
  expect(balance()).toBe(1_700 * TL);
});

it("offers a supplier no debt by hand, and says what was billed and paid", async () => {
  const place = larder({ at: "2026-12-15T12:00" });
  const { id: supplier } = place.save("party.contact", {
    name: "Toptancı",
    kind: "supplier",
  });
  place.receive(
    [{ material: place.material("Un").id, qty: KG, unitPrice: 10_000 * TL }],
    { supplier }
  );
  await openProgram("Müşteriler", { venue: place });
  fireEvent.click(await screen.findByRole("tab", { name: "Tedarikçiler" }));
  fireEvent.click(await screen.findByText("Toptancı"));
  await click("Diğer işlemler");
  await screen.findByRole("menuitem", { name: "Sil" });
  expect(screen.queryByRole("menuitem", { name: "Borç yaz" })).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Hesap dökümü" }));
  const statement = await screen.findByRole("table", { name: "Hesap dökümü" });
  for (const name of ["Ödenen", "Alacak", "Bakiye"])
    expect(within(statement).getByRole("columnheader", { name })).toBeTruthy();
  await waitFor(() => {
    expect(words(statement)).toContain("101,00 TL");
  });
  expect(words(statement)).not.toMatch(/[-−]101/u);
});
