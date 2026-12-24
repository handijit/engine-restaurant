import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import { unitOf } from "@handijitcom/engine-restaurant";
import type { StockState } from "@handijitcom/engine-restaurant";
import {
  Combobox,
  Field,
  ScaledInput,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";
import { useState } from "react";

import type { CardVat } from "../parts/vat";
import type { Page } from "../kit";

/** A material as its list and its card answer it. */
type MaterialRow = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly unit: string;
  readonly is_made: boolean;
  readonly packs: readonly { readonly name: string; readonly factor: number }[];
  readonly critical: number | null;
  /** Null until something is known of it. */
  readonly purchase_price: number | null;
  readonly vat: CardVat;
  readonly expires: boolean;
  readonly barcode: string | null;
  /** Its own depot; null is the first one. */
  readonly warehouse: string | null;
  readonly active: boolean;
  readonly stock: number;
  readonly value: number;
  readonly state: StockState;
};

/** What a new material is asked, on its own and beside a list being written; the rest is on its page. */
const MATERIAL_FIELDS = [
  "name",
  "unit",
  "is_made",
  "opening",
  "critical",
  "purchase_price",
  "expires",
] as const;

/** A material, found by name while typing or written on the spot. */
const MaterialField = ({
  error,
  isBoughtOnly = false,
  isRequired = false,
  label = "Malzeme",
  onChange,
  value,
}: {
  readonly label?: string;
  readonly value: MaterialRow | null;
  readonly onChange: (material: MaterialRow | null) => void;
  /** Leaves out what is made here: it is neither bought nor counted. */
  readonly isBoughtOnly?: boolean;
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
}): ReactElement => {
  const { call } = useEngine();
  const [search, setSearch] = useState("");
  const [typed, setTyped] = useState("");
  const [isAdding, setAdding] = useState(false);
  const list = useLoad(
    () =>
      call<Page<MaterialRow>>("inventory.material:list", {
        ...(search === "" ? {} : { search }),
        filters: {
          active: true,
          ...(isBoughtOnly
            ? { state: ["expired", "out", "critical", "enough"] }
            : {}),
        },
        limit: 20,
      }),
    [search, isBoughtOnly]
  );
  const rows = list.data?.rows ?? [];
  const options =
    value === null || rows.some(({ id }) => id === value.id)
      ? rows
      : [value, ...rows];
  return (
    <div className="restaurant-person">
      <Field label={label} isRequired={isRequired} error={error}>
        {(control) => (
          <Combobox
            {...control}
            label={label}
            labels={{
              placeholder: "Seçin",
              searchPlaceholder: "Malzeme adı",
              emptyMessage: "Bu adla malzeme yok.",
            }}
            options={options.map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
            value={value?.id ?? null}
            onSearch={(text) => {
              const asked = text.trim();
              setSearch(asked);
              if (asked !== "") setTyped(asked);
            }}
            isLoading={list.isLoading}
            onChange={(id) =>
              onChange(options.find((each) => each.id === id) ?? null)
            }
          />
        )}
      </Field>
      {value === null && (
        <WriteButton
          type="button"
          size={UISize.SMALL}
          variant={UIVariant.GHOST}
          onClick={() => setAdding(true)}
        >
          Yeni malzeme
        </WriteButton>
      )}
      {isAdding && (
        <ProgramRecordDialog
          record="material"
          title="Yeni malzeme"
          fields={MATERIAL_FIELDS}
          initial={{ name: typed }}
          onClose={() => setAdding(false)}
          onSaved={(row) => {
            setAdding(false);
            onChange(row as unknown as MaterialRow);
          }}
        />
      )}
    </div>
  );
};

type NumberProps = Omit<
  ComponentProps<typeof ScaledInput>,
  "maxFractionDigits" | "scaleDigits" | "suffix"
>;

/** A quantity in the unit the stock is kept in: 1,5 kg. */
const QtyInput = ({
  unit,
  ...input
}: NumberProps & { readonly unit: string }): ReactElement => (
  <ScaledInput
    {...input}
    scaleDigits={4}
    maxFractionDigits={unit === "adet" ? 2 : 3}
    suffix={unit}
  />
);

/** The same quantity as a recipe writes it: 180 g of what is kept in kilograms. */
const SmallQtyInput = ({
  unit,
  ...input
}: NumberProps & { readonly unit: string }): ReactElement => {
  const { parts, small } = unitOf(unit);
  return (
    <ScaledInput {...input} scaleDigits={parts === 1 ? 4 : 1} suffix={small} />
  );
};

export type { MaterialRow };
export { MATERIAL_FIELDS, MaterialField, QtyInput, SmallQtyInput };
