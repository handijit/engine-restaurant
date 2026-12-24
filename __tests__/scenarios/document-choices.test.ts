import { expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import { TL } from "../support/shop";

/** What the company switches on its papers (ORTAK section 15). */
it("prints the company's note on what the guest gets and leaves a printed paper as it was", () => {
  const place = larder({ kind: "cafe" });
  const { choices, offered } = place.call<{
    choices: Record<string, unknown>;
    offered: string[];
  }>("core.document.choices");
  // What the law wants on an invoice is printed whatever the company likes: it is not offered.
  expect(offered.toSorted()).toEqual(["logo", "note", "phone"]);
  const note = (text: string): void => {
    place.call("core.document.choices.save", { ...choices, note: text });
  };
  const paper = (order: string): string =>
    place.call<{ html: string }>("outputs.render", {
      output: "payment-slip",
      record: order,
    }).html;
  const tea = place.product("Çay", 30 * TL);
  const sold = (): string => {
    const { id } = place.order({ product: tea.id, qty: KG });
    place.call("billing.pay", {
      order: id,
      payments: [{ tender: place.tender("cash"), amount: 30 * TL }],
    });
    return id;
  };
  note("Yine bekleriz");
  const first = sold();
  expect(paper(first)).toContain("Yine bekleriz");
  note("İyi günler");
  expect(paper(first)).toContain("Yine bekleriz");
  expect(paper(first)).not.toContain("İyi günler");
  expect(paper(sold())).toContain("İyi günler");
});
