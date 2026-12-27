import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { ONE } from "@handijitcom/engine-restaurant";
import type { FloorPlan, OrderView } from "@handijitcom/engine-restaurant";
import {
  ChipGroup,
  Combobox,
  Field,
  FormGridItem,
  formatNumber,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { Stepper } from "../parts/stepper";
import { ActionDialog } from "../action-dialog";
import type { OrderWork } from "./use-order";

/** What goes elsewhere: the whole order to an empty table, into another one, or some of its lines. */
type Move =
  | { readonly to: "table" | "merge" }
  /** `line`: the one it was asked on. */
  | { readonly to: "lines"; readonly line: string | null };

const TEXTS = {
  table: {
    title: "Masa değiştir",
    submit: "Masayı değiştir",
    field: () => "Yeni masa",
    none: "Boş masa yok.",
  },
  merge: {
    title: "Birleştir",
    submit: "Birleştir",
    field: (other: string) => `Hangi ${other} birleştirilsin?`,
    none: "Birleştirilecek başka açık kayıt yok.",
  },
  lines: {
    title: "Ürün taşı",
    submit: "Taşı",
    field: () => "Nereye",
    none: "Taşınacak yer yok.",
  },
} as const;

const targetsOf = (
  to: Move["to"],
  order: OrderView,
  plan: FloorPlan | null,
  others: readonly OrderView[]
): { value: string; label: string }[] => {
  // A hall without a table yet is no place to say.
  const halls = (plan?.halls ?? []).filter(({ id }) =>
    plan?.tables.some(({ hallId }) => hallId === id)
  );
  // A hall after the other, each table by its name first: that is what is typed.
  const seated = halls.flatMap(({ id: hall }) =>
    (plan?.tables ?? []).filter(
      ({ hallId, order: on }) =>
        hallId === hall &&
        (to === "table" ? on === null : to === "merge" ? on !== null : true)
    )
  );
  return [
    ...seated
      .filter(({ order: on }) => on?.id !== order.id)
      .map(({ hallId, id, name, order: on }) => {
        const hall = halls.find((each) => each.id === hallId)?.name ?? "";
        return {
          value: to === "merge" ? `order:${on?.id ?? ""}` : `table:${id}`,
          label: [
            on === null || to === "merge" ? name : `${name} (dolu)`,
            ...(halls.length > 1 ? [hall] : []),
          ].join(" · "),
        };
      }),
    ...(to === "table"
      ? []
      : others
          .filter(({ id }) => id !== order.id)
          .map(({ id, name }) => ({ value: `order:${id}`, label: name }))),
  ];
};

/** Taşı ve birleştir: where to, and for some lines which. */
const MoveDialog = ({
  hasTables,
  move,
  onClose,
  onMoved,
  order,
  work,
}: {
  readonly move: Move;
  readonly order: OrderView;
  readonly hasTables: boolean;
  readonly work: OrderWork;
  readonly onClose: () => void;
  /** The order stands elsewhere now: which one holds it. */
  readonly onMoved: (order: OrderView) => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const places = useLoad(
    async () => ({
      plan: hasTables ? await call<FloorPlan>("floor.plan") : null,
      others: await call<readonly OrderView[]>("orders.active"),
    }),
    []
  );
  const texts = TEXTS[move.to];
  const field = texts.field(term("order.with"));
  const movable = order.lines.filter(({ qty }) => qty > 0);
  const [target, setTarget] = useState<string | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>(
    move.to === "lines" && move.line !== null ? [move.line] : []
  );
  const only =
    chosen.length === 1
      ? movable.find(({ id }) => id === chosen[0])
      : undefined;
  const most = Math.floor((only?.qty ?? 0) / ONE);
  const [asked, setAsked] = useState<number | null>(null);
  const count = Math.min(asked ?? most, most);
  const options =
    places.data === null
      ? []
      : targetsOf(move.to, order, places.data.plan, places.data.others);
  const send = async (): Promise<void> => {
    const [kind, id] = (target ?? "").split(":");
    const text = `${options.find(({ value }) => value === target)?.label ?? ""}: taşındı.`;
    if (move.to === "table") {
      onMoved(
        (
          await work.change(
            "orders.move-table",
            { order: order.id, table: id },
            { text }
          )
        ).order
      );
      return;
    }
    if (move.to === "merge") {
      onMoved(
        (
          await work.change(
            "orders.merge",
            { from: order.id, into: id },
            { text: "Birleştirildi." }
          )
        ).order
      );
      return;
    }
    await work.moveLines(
      {
        lines: chosen.map((line) => ({
          line,
          ...(only === undefined || count === most ? {} : { qty: count * ONE }),
        })),
        ...(kind === "order" ? { toOrder: id } : { toTable: id }),
      },
      text
    );
  };
  return (
    <ActionDialog
      title={texts.title}
      description={order.name}
      submitLabel={texts.submit}
      reads={[places]}
      isDirty={target !== null}
      missing={
        places.data !== null && options.length === 0
          ? texts.none
          : move.to === "lines" && chosen.length === 0
            ? "Taşınacak ürünü seçin."
            : target === null
              ? "Yerini seçin."
              : undefined
      }
      onClose={onClose}
      onSubmit={send}
    >
      {() => (
        <>
          {move.to === "lines" && (
            <FormGridItem span={12}>
              <Field label="Taşınacak ürünler" isRequired>
                {(control) => (
                  <ChipGroup
                    {...control}
                    isMultiple
                    label="Taşınacak ürünler"
                    options={movable.map(({ id, name, qty }) => ({
                      value: id,
                      label: `${formatNumber(qty / ONE, 2)} x ${name}`,
                    }))}
                    value={[...chosen]}
                    onChange={(ids) => {
                      setAsked(null);
                      setChosen(ids);
                    }}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          {most > 1 && (
            <FormGridItem span={12}>
              <Field label="Adet">
                {(control) => (
                  <Stepper
                    {...control}
                    label="Adet"
                    min={1}
                    max={most}
                    value={count}
                    onChange={setAsked}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <Field label={field} isRequired>
              {(control) => (
                <Combobox
                  {...control}
                  label={field}
                  labels={{
                    placeholder: "Seçin",
                    searchPlaceholder: "Masa ya da sipariş",
                    emptyMessage: "Bu adla masa ya da sipariş yok.",
                  }}
                  options={options}
                  value={target}
                  onChange={setTarget}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

export type { Move };
export { MoveDialog };
