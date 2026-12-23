import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import type { ContactKindId } from "@handijitcom/engine-restaurant";
import { Combobox, Field, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { Page } from "../kit";

type Person = { readonly id: string; readonly name: string };

const WORDS = {
  customer: { label: "Müşteri", add: "Yeni müşteri" },
  supplier: { label: "Tedarikçi", add: "Yeni tedarikçi" },
} as const;

/** A customer or a supplier: found by name or phone while typing, or written on the spot. */
const PersonField = ({
  canAdd = true,
  error,
  hint,
  isRequired = false,
  kind = "customer",
  label = WORDS[kind].label,
  onChange,
  value,
}: {
  readonly kind?: ContactKindId;
  readonly label?: string;
  readonly value: string | null;
  readonly onChange: (id: string | null) => void;
  readonly canAdd?: boolean;
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
  readonly hint?: string;
}): ReactElement => {
  const { call } = useEngine();
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<Person | null>(null);
  const [isAdding, setAdding] = useState(false);
  /** What was looked for last: a new card starts with it. */
  const [typed, setTyped] = useState("");
  const list = useLoad(
    () =>
      call<Page<Person>>("party.contact:list", {
        ...(search === "" ? {} : { search }),
        filters: { kind: [kind] },
        limit: 20,
      }),
    [kind, search]
  );
  const known = useLoad(
    () =>
      value === null || chosen?.id === value
        ? Promise.resolve(null)
        : call<Person>("party.contact:get", value),
    [value]
  );
  const rows = list.data?.rows ?? [];
  const shown = chosen?.id === value ? chosen : known.data;
  const options =
    value === null || shown === null || rows.some(({ id }) => id === value)
      ? rows
      : [shown, ...rows];
  return (
    <div className="restaurant-person">
      <Field
        label={label}
        isRequired={isRequired}
        {...(error === undefined ? {} : { error })}
        {...(hint === undefined ? {} : { hint })}
      >
        {(control) => (
          <Combobox
            {...control}
            label={label}
            labels={{
              placeholder: "Seçin",
              searchPlaceholder: "Ad ya da telefon",
              emptyMessage: "Bu adla kayıt yok.",
            }}
            options={options.map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
            value={value}
            onSearch={(text) => {
              const asked = text.trim();
              setSearch(asked);
              if (asked !== "") setTyped(asked);
            }}
            isLoading={list.isLoading}
            onChange={(id) => {
              setChosen(options.find((each) => each.id === id) ?? null);
              onChange(id);
            }}
          />
        )}
      </Field>
      {canAdd && value === null && (
        <WriteButton
          type="button"
          size={UISize.SMALL}
          variant={UIVariant.GHOST}
          onClick={() => setAdding(true)}
        >
          {WORDS[kind].add}
        </WriteButton>
      )}
      {isAdding && (
        <ProgramRecordDialog
          record="contact"
          title={WORDS[kind].add}
          fields={["name", "phone"]}
          initial={{
            kind,
            ...(typed === ""
              ? {}
              : { [/^[\d\s+()-]+$/.test(typed) ? "phone" : "name"]: typed }),
          }}
          onClose={() => setAdding(false)}
          onSaved={(row) => {
            setAdding(false);
            setChosen(row as unknown as Person);
            onChange(row.id);
          }}
        />
      )}
    </div>
  );
};

export { PersonField };
