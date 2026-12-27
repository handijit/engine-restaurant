import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { OptionRecipe } from "@handijitcom/engine-restaurant";
import { ChipGroup, Field, FormGridItem, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog, useClosedOn } from "../action-dialog";
import { missingOf, RecipeLinesField } from "./recipe-lines";
import type { DraftLine } from "./recipe-lines";

/** What each option of a group adds to a dish's recipe, or leaves out of it. */
const OptionRecipesDialog = ({
  group: { id, name },
  onClose,
}: {
  readonly group: { readonly id: string; readonly name: string };
  readonly onClose: () => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<readonly OptionRecipe[]>("recipes.options", { group: id }),
    [id]
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<
    Readonly<Record<string, readonly DraftLine[]>>
  >({});
  const options = load.data ?? [];
  const current = options.find((option) => option.id === chosen) ?? options[0];
  useClosedOn(load.error, onClose);
  if (current === undefined) return null;
  return (
    <ActionDialog
      title={`${name}: seçeneklerin malzemesi`}
      description="Eklenen malzemeyi artı, çıkarılanı eksi miktarla yazın. Çıkarılacak miktar reçetedekinden çoksa malzeme hiç düşmez."
      size="standard"
      submitLabel="Kaydet"
      reads={[load]}
      fields={["lines"]}
      isDirty={Object.keys(drafts).length > 0}
      missing={
        Object.keys(drafts).length === 0
          ? "Değişen bir şey yok."
          : missingOf(Object.values(drafts).flat())
      }
      onClose={onClose}
      onSubmit={async () => {
        for (const [option, lines] of Object.entries(drafts)) {
          await call("recipes.option.save", {
            option,
            lines,
            before: options.find(({ id: one }) => one === option)?.lines,
          });
          // Written: not asked again when a later one is refused.
          setDrafts((kept) =>
            Object.fromEntries(
              Object.entries(kept).filter(([one]) => one !== option)
            )
          );
          load.reload();
        }
        toast.success("Seçeneklerin malzemesi kaydedildi.");
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field label="Seçenek">
              {(control) => (
                <ChipGroup
                  {...control}
                  label="Seçenek"
                  options={options.map((option) => ({
                    value: option.id,
                    label: option.name,
                  }))}
                  value={current.id}
                  onChange={(option) => setChosen(option ?? current.id)}
                />
              )}
            </Field>
          </FormGridItem>
          <RecipeLinesField
            key={current.id}
            hasWaste={false}
            lines={drafts[current.id] ?? current.lines}
            onChange={(lines) => setDrafts({ ...drafts, [current.id]: lines })}
            problem={problem("lines")}
          />
        </>
      )}
    </ActionDialog>
  );
};

export { OptionRecipesDialog };
