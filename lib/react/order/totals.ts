import { discountName } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";
import type { OrderView } from "@handijitcom/engine-restaurant";

import { moneyText } from "../kit";

type Row = { readonly term: string; readonly description: string };

/** What an order's lines come to and what is taken off them, one row each; none without any. */
const offRows = ({
  comp,
  discount,
  gross,
  off,
  offAmount,
}: OrderView): readonly Row[] => {
  const taken = [
    { term: "İndirim", amount: discount },
    { term: "İkram", amount: comp },
    { term: discountName(off as Discount | null), amount: offAmount },
  ].filter(({ amount }) => amount !== 0);
  return taken.length === 0
    ? []
    : [
        { term: "Ara toplam", description: moneyText(gross) },
        ...taken.map(({ amount, term }) => ({
          term,
          description: moneyText(0 - amount),
        })),
      ];
};

export { offRows };
