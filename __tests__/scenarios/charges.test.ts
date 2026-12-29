// "Borç yaz": a debt of the customer that comes from no order.
import { expect, it } from "vitest";

import type { AnyRow } from "../support/restaurant";
import { shop, TL } from "../support/shop";

type State = {
  balance: number;
  debts: { label: string; date: string; open: number }[];
};
const DAY = "2026-12-12";
const TODAY = "2026-12-15";
const FOR = { date: DAY, description: "Kırılan tabak" };

const owing = () => {
  const place = shop({ at: `${TODAY}T12:00` });
  const { id: contact } = place.customer("Mehmet Kaya");
  const { id: charge } = place.call<AnyRow>("party.charge", {
    contact,
    amount: 1_000 * TL,
    ...FOR,
  });
  const state = (): State => place.call("party.account.state", { contact });
  const collect = (amount: number): unknown =>
    place.call("billing.collect", {
      contact,
      amount: amount * TL,
      tender: place.tender("cash"),
    });
  const issue = (channel: string, input: object) =>
    place.answer<{ code: string; message: string; details?: object }>(
      channel,
      input
    );
  return { ...place, charge, collect, contact, issue, state };
};

it("writes a debt that is the customer's alone: no order, no money", () => {
  const { call, charge, contact, read, state } = owing();
  expect(state()).toMatchObject({
    balance: 1_000 * TL,
    debts: [{ label: "Kırılan tabak", date: DAY, open: 1_000 * TL }],
  });
  expect(
    call<{ rows: unknown[] }>("party.account.statement", { contact }).rows
  ).toMatchObject([
    {
      document: "charge",
      documentId: charge,
      type: "Borç",
      description: "Kırılan tabak",
      balance: 1_000 * TL,
    },
  ]);
  for (const table of ["treasury_movement", "restaurant_order"])
    expect(read(`SELECT COUNT(*) AS n FROM ${table}`)).toEqual([{ n: 0 }]);
  call("party.charge", { contact, amount: 50 * TL, date: TODAY });
  expect(state().debts[1]).toMatchObject({ label: "Borç", open: 50 * TL });
});

it("changes and takes back a debt, and writes it again as it was", () => {
  const { call, charge, contact, issue, state } = owing();
  const get = (): unknown => call("party.charge.get", { charge });
  call("party.charge.change", { charge, ...FOR, amount: 800 * TL });
  // Its day stays its own though the difference is written today.
  expect(get()).toEqual({ ...FOR, amount: 800 * TL });
  expect(state().balance).toBe(800 * TL);
  const was = call<object>("party.charge.reverse", { charge });
  expect(was).toEqual({ ...FOR, amount: 800 * TL });
  expect(get()).toBeNull();
  expect(state()).toMatchObject({ balance: 0, debts: [] });
  expect(issue("party.charge.reverse", { charge }).code).toBe("NOT_FOUND");
  call("party.charge", { ...was, contact });
  expect(state().balance).toBe(800 * TL);
});

it("opens a corrected debt from its lines, and a deleted one from none", () => {
  const { call, charge, contact } = owing();
  const opens = (): unknown =>
    call<{ rows: { document: string; documentId: string }[] }>(
      "party.account.statement",
      { contact }
    ).rows.map(({ document, documentId }) => [document, documentId === charge]);
  call("party.charge.change", { charge, ...FOR, amount: 800 * TL });
  expect(opens()).toEqual([
    ["charge", true],
    ["charge", true],
  ]);
  call("party.charge.reverse", { charge });
  expect(opens()).toEqual([
    ["movement", true],
    ["movement", true],
  ]);
});

it("asks before a debt falls below what was collected of it; the money stays the customer's", () => {
  const { call, charge, collect, contact, issue, state } = owing();
  collect(600);
  const right = { charge, ...FOR };
  // What is still above the money needs no question.
  call("party.charge.change", { ...right, amount: 700 * TL });
  expect(state()).toMatchObject({ debts: [{ open: 100 * TL }] });
  const refusal = issue("party.charge.change", { ...right, amount: 400 * TL });
  expect(refusal.message.replaceAll("\u00a0", " ")).toBe(
    "Bu borcun 600,00 TL kadarı tahsil edilmiş; 200,00 TL müşterinin alacağı olur. Yine de değişsin mi?"
  );
  expect(refusal.details).toMatchObject({ accept: "collected" });
  expect(issue("party.charge.reverse", { charge }).message).toMatch(
    /Yine de silinsin mi/
  );
  call("party.charge.reverse", { charge, accept: ["collected"] });
  expect(state()).toMatchObject({ balance: -600 * TL, debts: [] });
  // The next debt is paid from it.
  call("party.charge", { contact, amount: 900 * TL, date: TODAY });
  expect(state()).toMatchObject({
    balance: 300 * TL,
    debts: [{ open: 300 * TL }],
  });
});
