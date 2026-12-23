import type { RecordFormDialogProps } from "@handijitcom/app-kit/records";
import { ALLERGENS } from "@handijitcom/engine-restaurant";
import { ChipGroup } from "@handijitcom/ui";

/** The product's own editors: the allergens are chosen from the fourteen, not typed in rows. */
const PRODUCT_EDITORS: NonNullable<RecordFormDialogProps["renderField"]> = {
  allergens: ({ control, label, onChange, value }) => (
    <ChipGroup<string>
      {...control}
      isMultiple
      label={label}
      options={[...ALLERGENS]}
      value={((value ?? []) as { allergen: string }[]).map(
        ({ allergen }) => allergen
      )}
      onChange={(chosen) =>
        onChange(chosen.map((allergen: string) => ({ allergen })))
      }
    />
  ),
};

export { PRODUCT_EDITORS };
