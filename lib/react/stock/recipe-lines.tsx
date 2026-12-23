import { WriteButton } from "@handijitcom/app-kit/react";
import { FormGridItem, ScaledInput, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { MaterialField, SmallQtyInput } from "./fields";

/** A material of a recipe while it is written. */
type DraftLine = {
  readonly material: string;
  readonly name: string;
  readonly unit: string;
  readonly qty: number | null;
  readonly waste?: number | null;
};

const MOST = 100_000_000;

/** What the lines still lack; undefined when they can be saved. */
const missingOf = (lines: readonly DraftLine[]): string | undefined => {
  const empty = lines.find(({ qty }) => (qty ?? 0) === 0);
  return empty === undefined ? undefined : `${empty.name} miktarını yazın.`;
};

/** The materials of a recipe, each with how much of it; the last field adds one more. */
const RecipeLinesField = ({
  hasWaste = true,
  lines,
  onChange,
  problem,
}: {
  readonly lines: readonly DraftLine[];
  readonly onChange: (lines: readonly DraftLine[]) => void;
  /** An option says what it adds or takes away; it has no waste of its own. */
  readonly hasWaste?: boolean;
  readonly problem: string | undefined;
}): ReactElement => {
  const set = (material: string, values: Partial<DraftLine>): void =>
    onChange(
      lines.map((line) =>
        line.material === material ? { ...line, ...values } : line
      )
    );
  return (
    <>
      {lines.length > 0 && (
        <FormGridItem span={12}>
          <ul className="restaurant-shares">
            {lines.map(({ material, name, qty, unit, waste }) => (
              <li key={material}>
                <span>{name}</span>
                <SmallQtyInput
                  aria-label={`Miktar: ${name}`}
                  className="restaurant-number"
                  unit={unit}
                  min={hasWaste ? 0 : -MOST}
                  max={MOST}
                  value={qty}
                  onChange={(value) => set(material, { qty: value })}
                />
                {hasWaste && (
                  <ScaledInput
                    aria-label={`Fire oranı: ${name}`}
                    className="restaurant-number"
                    scaleDigits={2}
                    max={10_000}
                    prefix="Fire %"
                    value={waste ?? 0}
                    onChange={(value) => set(material, { waste: value })}
                  />
                )}
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  aria-label={`Çıkar: ${name}`}
                  onClick={() =>
                    onChange(lines.filter((line) => line.material !== material))
                  }
                >
                  Çıkar
                </WriteButton>
              </li>
            ))}
          </ul>
        </FormGridItem>
      )}
      <FormGridItem span={12}>
        <MaterialField
          // A chosen one goes to the list and the field is empty again.
          key={lines.length}
          label="Malzeme ekle"
          value={null}
          error={problem}
          onChange={(chosen) => {
            if (
              chosen !== null &&
              lines.every(({ material }) => material !== chosen.id)
            )
              onChange([
                ...lines,
                {
                  material: chosen.id,
                  name: chosen.name,
                  unit: chosen.unit,
                  qty: null,
                },
              ]);
          }}
        />
      </FormGridItem>
    </>
  );
};

export type { DraftLine };
export { missingOf, RecipeLinesField };
