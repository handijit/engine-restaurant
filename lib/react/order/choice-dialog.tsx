import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { ONE } from "@handijitcom/engine-restaurant";
import type {
  MenuPart,
  OptionGroup,
  SaleCard,
} from "@handijitcom/engine-restaurant";
import { ChipGroup, Field, FormGridItem, Input } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { Stepper } from "../parts/stepper";
import { ActionDialog } from "../action-dialog";
import { moneyText } from "../kit";

/** A name with what it adds to the price: "Kaşar +15,00 TL". */
const priced = (name: string, extra: number): string =>
  extra === 0
    ? name
    : `${name} ${extra > 0 ? "+" : "−"}${moneyText(Math.abs(extra))}`;

const askedOf = ({ max, min }: OptionGroup): string =>
  min === max
    ? `${String(min)} seçim`
    : min === 0
      ? `En çok ${String(max)} seçim`
      : `${String(min)}–${String(max)} seçim`;

/** What is chosen of a dish's options, a chip row a group. */
const OptionFields = ({
  chosen,
  groups,
  onChange,
}: {
  readonly groups: readonly OptionGroup[];
  readonly chosen: readonly string[];
  readonly onChange: (chosen: readonly string[]) => void;
}): ReactElement => (
  <>
    {groups.map((group) => {
      const own = group.options.map(({ id }) => id);
      const others = chosen.filter((id) => !own.includes(id));
      const picked = chosen.filter((id) => own.includes(id));
      const options = group.options.map(({ id, name, priceDelta }) => ({
        value: id,
        label: priced(name, priceDelta),
      }));
      return (
        <FormGridItem key={group.id} span={12}>
          <Field
            label={group.name}
            hint={askedOf(group)}
            isRequired={group.min > 0}
          >
            {(control) =>
              group.max === 1 ? (
                <ChipGroup
                  {...control}
                  label={group.name}
                  options={options}
                  value={picked[0] ?? null}
                  onChange={(value) =>
                    onChange(value === null ? others : [...others, value])
                  }
                />
              ) : (
                <ChipGroup
                  {...control}
                  isMultiple
                  label={group.name}
                  options={options}
                  value={[...picked]}
                  onChange={(values) => onChange([...others, ...values])}
                />
              )
            }
          </Field>
        </FormGridItem>
      );
    })}
  </>
);

type Dish = { readonly product: string; readonly options: readonly string[] };
const NO_DISH: Dish = { product: "", options: [] };

/** A part of a menu: its dish, then what that dish is asked. */
const PartFields = ({
  dish: { options, product },
  onChange,
  part,
}: {
  readonly part: MenuPart;
  readonly dish: Dish;
  readonly onChange: (dish: Dish) => void;
}): ReactElement => {
  const { call } = useEngine();
  const card = useLoad(
    () =>
      product === ""
        ? Promise.resolve(null)
        : call<SaleCard>("catalog.card", { product }),
    [product]
  );
  return (
    <>
      <FormGridItem span={12}>
        <Field label={part.name} isRequired>
          {(control) => (
            <ChipGroup
              {...control}
              label={part.name}
              options={part.products.map(({ extra, id, isSoldOut, name }) => ({
                value: id,
                label: isSoldOut ? `${name} (tükendi)` : priced(name, extra),
                isDisabled: isSoldOut,
              }))}
              value={product === "" ? null : product}
              onChange={(value) =>
                onChange({ product: value ?? "", options: [] })
              }
            />
          )}
        </Field>
      </FormGridItem>
      {card.data?.id === product && (
        <OptionFields
          groups={card.data.optionGroups}
          chosen={options}
          onChange={(chosen) => onChange({ product, options: chosen })}
        />
      )}
    </>
  );
};

/** What a product asks before it is added: its portion, its options, a menu's dishes. */
const ChoiceDialog = ({
  card,
  initialCount = 1,
  isOne = false,
  onAdd,
  onClose,
}: {
  readonly card: SaleCard;
  /** How many were asked for before the product was pressed. */
  readonly initialCount?: number;
  /** A gift: one of it, whatever is chosen. */
  readonly isOne?: boolean;
  readonly onAdd: (line: Readonly<Record<string, unknown>>) => Promise<void>;
  readonly onClose: () => void;
}): ReactElement => {
  const { term } = useEngine();
  const { optionGroups, parts, portions } = card;
  const [portionId, setPortion] = useState(portions[0]?.id ?? "");
  const [options, setOptions] = useState<readonly string[]>([]);
  // Each part starts with the first dish that is there: most guests take the menu as it is.
  const [dishes, setDishes] = useState<Readonly<Record<string, Dish>>>(() =>
    Object.fromEntries(
      parts.map(({ name, products }) => [
        name,
        {
          product: products.find(({ isSoldOut }) => !isSoldOut)?.id ?? "",
          options: [],
        },
      ])
    )
  );
  const [count, setCount] = useState(initialCount);
  const [note, setNote] = useState("");
  const [isDirty, setDirty] = useState(false);
  const touch = <T,>(set: (value: T) => void) => {
    return (value: T): void => {
      setDirty(true);
      set(value);
    };
  };
  return (
    <ActionDialog
      title={card.name}
      submitLabel="Ekle"
      isDirty={isDirty}
      onClose={onClose}
      onSubmit={() =>
        onAdd({
          product: card.id,
          portion: portionId,
          options,
          choices: parts.map(({ name }) => ({
            part: name,
            ...(dishes[name] ?? NO_DISH),
          })),
          qty: count * ONE,
          note,
        })
      }
    >
      {() => (
        <>
          {portions.length > 1 && (
            <FormGridItem span={12}>
              <Field label="Porsiyon" isRequired>
                {(control) => (
                  <ChipGroup
                    {...control}
                    label="Porsiyon"
                    options={portions.map(({ id, name, price }) => ({
                      value: id,
                      label: `${name} ${moneyText(price)}`,
                    }))}
                    value={portionId}
                    onChange={(value) => {
                      if (value !== null) touch(setPortion)(value);
                    }}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <OptionFields
            groups={optionGroups}
            chosen={options}
            onChange={touch(setOptions)}
          />
          {parts.map((part) => (
            <PartFields
              key={part.name}
              part={part}
              dish={dishes[part.name] ?? NO_DISH}
              onChange={(dish) =>
                touch(setDishes)({ ...dishes, [part.name]: dish })
              }
            />
          ))}
          {!isOne && (
            <FormGridItem span={6}>
              <Field label="Adet">
                {(control) => (
                  <Stepper
                    {...control}
                    label="Adet"
                    min={1}
                    max={999}
                    value={count}
                    onChange={touch(setCount)}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <FormGridItem span={6}>
            <Field label={`${term("sendTo")} not`}>
              {(control) => (
                <Input
                  {...control}
                  value={note}
                  maxLength={200}
                  onChange={(event) => touch(setNote)(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

export { ChoiceDialog };
