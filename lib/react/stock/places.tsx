import type { FormRead } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { Field, FormGridItem, Select } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { moneyText } from "../kit";
import type { Page } from "../kit";
import { SmallList } from "../parts/small-list";

type Place = { readonly id: string; readonly name: string };

/** The depots in use; one is never asked for. */
const usePlaces = (): {
  readonly places: readonly Place[];
  /** What a form drawn from them waits for. */
  readonly read: FormRead;
} => {
  const { call } = useEngine();
  const load = useLoad(
    () =>
      call<Page<Place>>("inventory.warehouse:list", {
        filters: { active: true },
        limit: 100,
      }),
    []
  );
  return { places: load.data?.rows ?? [], read: load };
};

/** Which depot, where there is more than one. */
const PlaceField = ({
  error,
  label,
  onChange,
  options,
  span = 12,
  value,
}: {
  readonly label: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  readonly value: string | null;
  readonly onChange: (id: string) => void;
  readonly error?: string | undefined;
  readonly span?: 6 | 12;
}): ReactElement | null =>
  options.length < 2 ? null : (
    <FormGridItem span={span}>
      <Field label={label} isRequired error={error}>
        {(control) => (
          <Select
            {...control}
            label={label}
            options={options.map((option) => ({
              value: option.id,
              label: option.label,
            }))}
            value={value ?? ""}
            onChange={onChange}
          />
        )}
      </Field>
    </FormGridItem>
  );

/** Depolar: where the materials stand. */
const PlacesPanel = (): ReactElement => (
  <SmallList<
    Place & {
      readonly version: number;
      readonly active: boolean;
      readonly is_main: boolean;
      readonly value: number;
    }
  >
    channel="inventory.warehouse"
    record="warehouse"
    label="Depolar"
    addLabel="Yeni depo"
    emptyMessage="Henüz depo yok."
    nameOf={({ name }) => name}
    columns={[
      {
        key: "name",
        isWrapped: true,
        label: "Depo",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "active",
        label: "Kullanımda",
        render: ({ active }) => (active ? "Evet" : "Hayır"),
      },
      {
        key: "is_main",
        label: "Tür",
        render: ({ is_main }) => (is_main ? "Ana depo" : "–"),
      },
      {
        key: "value",
        readOnly: "computed",
        label: "Stok değeri",
        isMoney: true,
        isAlwaysVisible: true,
        render: ({ value }) => (value === 0 ? "–" : moneyText(value)),
      },
    ]}
  />
);

export { PlaceField, PlacesPanel, usePlaces };
export type { Place };
