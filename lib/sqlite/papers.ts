import type { JsonValue } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import { OUTPUT, restaurantError } from "@handijitcom/engine-restaurant";

import { RESTAURANT_TABLE } from "./schema";

/** The papers of an order that is still changing: each printing says what was true then. */
type PaperKind = "address" | "bill";
type Said = Readonly<Record<string, unknown>>;

type Papers = {
  /** The paper of what is true now: the last one again when nothing changed since. */
  readonly keep: (
    kind: PaperKind,
    order: string,
    said: Said
  ) => { readonly id: string; readonly seq: number };
  readonly read: (id: string) => { readonly seq: number; readonly said: Said };
};

const OUTPUT_OF = {
  address: OUTPUT.addressSlip,
  bill: OUTPUT.bill,
} as const;

const createPapers = (
  data: DataContext,
  { now, outputs }: { readonly now: () => string; readonly outputs: Outputs }
): Papers => {
  const store = createStore<{ id: string; seq: number; data_json: string }>(
    data,
    RESTAURANT_TABLE.bill
  );
  return {
    keep: (kind, order, said) => {
      const last = store.list({
        where: "order_id = ? AND kind = ?",
        params: [order, kind],
        orderBy: "seq DESC",
      })[0];
      if (last !== undefined) {
        const before = JSON.parse(last.data_json) as { at: string };
        if (
          JSON.stringify(before) === JSON.stringify({ ...said, at: before.at })
        )
          return { id: last.id, seq: last.seq };
      }
      const seq = (last?.seq ?? 0) + 1;
      const at = now();
      const { id } = store.insert({
        order_id: order,
        kind,
        seq,
        data_json: { ...said, at } as unknown as JsonValue,
        at,
      } as never);
      outputs.render({ output: OUTPUT_OF[kind], record: id });
      return { id, seq };
    },
    read: (id) => {
      const row = store.get(id);
      if (row === undefined)
        throw restaurantError("NOT_FOUND", "Belge bulunamadı.");
      return { seq: row.seq, said: JSON.parse(row.data_json) as Said };
    },
  };
};

export type { Papers };
export { createPapers };
