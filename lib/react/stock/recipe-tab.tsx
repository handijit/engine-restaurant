import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  ONE,
  OUTPUT,
  qtyText,
  smallText,
  unitOf,
} from "@handijitcom/engine-restaurant";
import type { DishRecipe, RecipeView } from "@handijitcom/engine-restaurant";
import {
  Button,
  DataTable,
  EmptyState,
  Field,
  formatPercent,
  FormGridItem,
  ScaledInput,
  Select,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { numberCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { moneyText, useRun, useWrite } from "../kit";
import { missingOf, RecipeLinesField } from "./recipe-lines";
import type { DraftLine } from "./recipe-lines";
import { readOnly, useCellWrite } from "../parts/cells";

/** The recipe every portion shares; "" marks an empty box. */
const EVERY = "every";

/** Past this share of the price a dish leaves little behind. */
const HIGH_RATIO = 3_500;
/** The most of a material one recipe takes (`Qty4`). */
const MOST_IN_RECIPE = 100_000_000;

const RatioBadge = ({
  ratio,
}: {
  readonly ratio: number | null;
}): ReactElement =>
  ratio === null ? (
    <StatusBadge tone="neutral">Bilinmiyor</StatusBadge>
  ) : (
    <StatusBadge tone={ratio > HIGH_RATIO ? "warning" : "success"}>
      {formatPercent(ratio / 100)}
    </StatusBadge>
  );

/** What a dish, or a material made here, is made of. */
const RecipeDialog = ({
  dish: { id, name, portions, recipes, unit },
  onClose,
  onDone,
  recipe,
}: {
  readonly dish: DishRecipe;
  /** The recipe to change; null writes a new one. */
  readonly recipe: RecipeView | null;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const write = useWrite();
  const free = [
    { value: EVERY, label: "Bütün porsiyonlar" },
    ...portions.map((portion) => ({ value: portion.id, label: portion.name })),
  ].filter(({ value }) =>
    recipes.every(({ portionId }) => (portionId ?? EVERY) !== value)
  );
  const [portion, setPortion] = useState(free[0]?.value ?? EVERY);
  const [made, setMade] = useState<number | null>(recipe?.yield ?? ONE);
  const [lines, setLines] = useState<readonly DraftLine[]>(recipe?.lines ?? []);
  return (
    <ActionDialog
      title={recipe === null ? "Reçete yaz" : "Reçeteyi düzenle"}
      description={name}
      size="standard"
      submitLabel="Kaydet"
      fields={["lines", "yield"]}
      isDirty={
        lines !== (recipe?.lines ?? lines) || made !== (recipe?.yield ?? ONE)
      }
      missing={
        lines.length === 0
          ? "En az bir malzeme ekleyin."
          : (made ?? 0) === 0
            ? "Çıkan miktarı yazın."
            : missingOf(lines)
      }
      onClose={onClose}
      onSubmit={async () => {
        await write(
          "recipes.recipe:save",
          {
            ...(recipe === null
              ? {
                  product: id,
                  portion: portion === EVERY ? null : portion,
                }
              : { id: recipe.id, version: recipe.version }),
            yield: made,
            lines: lines.map(({ material, qty, waste }) => ({
              material,
              qty,
              waste: waste ?? 0,
            })),
          },
          { done: "Reçete kaydedildi.", onUndone: onDone }
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          {recipe === null && portions.length > 1 && (
            <FormGridItem span={6}>
              <Field label="Porsiyon">
                {(control) => (
                  <Select
                    {...control}
                    label="Porsiyon"
                    options={free}
                    value={portion}
                    onChange={setPortion}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <FormGridItem span={6}>
            <Field
              label="Çıkan miktar"
              isRequired
              error={problem("yield")}
              hint={
                unit === null
                  ? "Aşağıdaki malzemelerden kaç porsiyon çıkıyor?"
                  : "Aşağıdaki malzemelerden ne kadar çıkıyor?"
              }
            >
              {(control) => (
                <ScaledInput
                  {...control}
                  scaleDigits={4}
                  max={100_000_000}
                  suffix={unit ?? "porsiyon"}
                  value={made}
                  onChange={setMade}
                />
              )}
            </Field>
          </FormGridItem>
          <RecipeLinesField
            lines={lines}
            onChange={setLines}
            problem={problem("lines")}
          />
        </>
      )}
    </ActionDialog>
  );
};

type RecipeLine = RecipeView["lines"][number];

const RecipeLines = ({
  lines,
  onSave,
}: Pick<RecipeView, "lines"> & {
  readonly onSave: (lines: readonly RecipeLine[]) => Promise<string | null>;
}): ReactElement => {
  const change = (
    row: RecipeLine,
    said: Partial<RecipeLine>
  ): Promise<string | null> =>
    onSave(lines.map((line) => (line === row ? { ...line, ...said } : line)));
  return (
    <DataTable<RecipeView["lines"][number]>
      label="Reçetedeki malzemeler"
      rows={[...lines]}
      getRowKey={({ material }) => material}
      columns={readOnly("computed", [
        {
          key: "name",
          label: "Malzeme",
          isAlwaysVisible: true,
          render: ({ name }) => name,
        },
        {
          key: "qty",
          label: "Miktar",
          isNumeric: true,
          isAlwaysVisible: true,
          render: ({ qty, unit }) => smallText(qty, unit),
          edit: {
            draw: (slot) => {
              // As its form asks it: 180 g of what is kept in kilograms.
              const { parts, small } = unitOf(slot.row.unit);
              return numberCell<RecipeLine>({
                scaleDigits: parts === 1 ? 4 : 1,
                suffix: small,
                max: MOST_IN_RECIPE,
                value: ({ qty }) => qty,
                onSave: (row, qty) =>
                  (qty ?? 0) === 0
                    ? Promise.resolve(`${row.name} miktarını yazın.`)
                    : change(row, { qty: qty as number }),
              }).draw(slot);
            },
          },
        },
        {
          key: "waste",
          label: "Fire",
          isNumeric: true,
          render: ({ waste }) =>
            waste === 0 ? "–" : formatPercent(waste / 100),
          edit: numberCell({
            scaleDigits: 2,
            max: 10_000,
            prefix: "%",
            value: ({ waste }) => waste,
            onSave: (row, waste) => change(row, { waste: waste ?? 0 }),
          }),
        },
        {
          key: "cost",
          label: "Maliyet",
          isMoney: true,
          render: ({ cost }) => moneyText(cost),
        },
      ])}
    />
  );
};

/** Maliyet: what each portion costs beside its price. */
const Costs = ({ portions }: Pick<DishRecipe, "portions">): ReactElement => (
  <TableCard title="Maliyet">
    <DataTable<DishRecipe["portions"][number]>
      label="Maliyet"
      rows={[...portions]}
      getRowKey={({ id }) => id}
      columns={readOnly("computed", [
        {
          key: "name",
          label: "Porsiyon",
          isAlwaysVisible: true,
          render: ({ name }) => (name === "" ? "Tek porsiyon" : name),
        },
        {
          key: "price",
          label: "Fiyat (KDV dahil)",
          isMoney: true,
          render: ({ price }) => moneyText(price),
        },
        {
          key: "cost",
          label: "Malzeme maliyeti",
          isMoney: true,
          isAlwaysVisible: true,
          render: ({ cost }) => (cost === null ? "–" : moneyText(cost)),
        },
        {
          key: "ratio",
          label: "Fiyata oranı",
          isAlwaysVisible: true,
          render: ({ ratio }) => <RatioBadge ratio={ratio} />,
        },
      ])}
    />
  </TableCard>
);

/** Reçete: a tab of a dish's page and of a material's that is made here. */
const RecipeTab = ({
  onChanged = () => undefined,
  product,
}: {
  readonly product: string;
  readonly onChanged?: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const write = useCellWrite();
  const run = useRun();
  const [dialog, setDialog] = useState<{ recipe: RecipeView | null } | null>(
    null
  );
  const load = useLoad(
    () => call<DishRecipe>("recipes.of", { product }),
    [product]
  );
  const refresh = (): void => {
    load.reload();
    onChanged();
  };
  const { data } = load;
  const isDish = data?.unit === null;
  const canAdd =
    data !== null &&
    (data.recipes.length === 0 ||
      (data.portions.length > 1 &&
        data.recipes.length <= data.portions.length));
  const saveLines = (
    { id, version, yield: made }: RecipeView,
    lines: readonly RecipeLine[]
  ): Promise<string | null> =>
    write(
      "recipes.recipe:save",
      {
        id,
        version,
        yield: made,
        lines: lines.map(({ material, qty, waste }) => ({
          material,
          qty,
          waste,
        })),
      },
      refresh
    );
  const remove = async ({ id, version }: RecipeView): Promise<void> => {
    await run(
      "recipes.recipe:remove",
      { id, version },
      { done: "Reçete silindi.", onUndone: refresh }
    );
    refresh();
  };
  const countAsIs = async (): Promise<void> => {
    await run(
      "recipes.resale",
      { product },
      {
        done: "Artık her satışta stoktan bir adet düşer.",
        onUndone: refresh,
      }
    );
    refresh();
  };
  return (
    <PatternState
      isLoading={data === null}
      error={load.error}
      onRetry={load.reload}
    >
      {data !== null && (
        <div className="restaurant-stack">
          {data.recipes.length === 0 ? (
            <EmptyState
              title="Henüz reçete yok."
              description={
                isDish
                  ? "Reçetesi yazılınca satıldıkça malzemeleri stoktan düşer ve maliyeti görünür. Su, kola gibi olduğu gibi satılanı tek tıkla stoktan sayabilirsiniz."
                  : "İçindekileri yazın; bir üründe kullanıldıkça stoktan onlar düşer."
              }
              action={
                <div className="restaurant-actions">
                  <WriteButton
                    type="button"
                    variant={UIVariant.PRIMARY}
                    onClick={() => setDialog({ recipe: null })}
                  >
                    Reçete yaz
                  </WriteButton>
                  {isDish && (
                    <WriteButton
                      type="button"
                      variant={UIVariant.SECONDARY}
                      onClick={() => void countAsIs()}
                    >
                      Olduğu gibi satılıyor, stoktan say
                    </WriteButton>
                  )}
                </div>
              }
            />
          ) : (
            <>
              {isDish && <Costs portions={data.portions} />}
              {data.recipes.map((recipe) => {
                const portion =
                  data.portions.find(({ id }) => id === recipe.portionId)
                    ?.name ?? "";
                const title = portion === "" ? "Reçete" : `Reçete · ${portion}`;
                return (
                  <TableCard
                    key={recipe.id}
                    title={title}
                    toolbar={
                      <>
                        <span>{`Çıkan miktar ${qtyText(recipe.yield, data.unit ?? "porsiyon")}`}</span>
                        <WriteButton
                          type="button"
                          size={UISize.SMALL}
                          variant={UIVariant.GHOST}
                          aria-label={`Düzenle: ${title}`}
                          onClick={() => setDialog({ recipe })}
                        >
                          Düzenle
                        </WriteButton>
                        <WriteButton
                          type="button"
                          size={UISize.SMALL}
                          variant={UIVariant.GHOST}
                          aria-label={`Sil: ${title}`}
                          onClick={() => void remove(recipe)}
                        >
                          Sil
                        </WriteButton>
                      </>
                    }
                  >
                    <RecipeLines
                      lines={recipe.lines}
                      onSave={(lines) => saveLines(recipe, lines)}
                    />
                  </TableCard>
                );
              })}
              <div className="restaurant-actions">
                <Button
                  type="button"
                  variant={UIVariant.SECONDARY}
                  onClick={() =>
                    void print({ output: OUTPUT.recipeCard, record: product })
                  }
                >
                  Reçeteyi yazdır
                </Button>
                {canAdd && (
                  <WriteButton
                    type="button"
                    variant={UIVariant.SECONDARY}
                    onClick={() => setDialog({ recipe: null })}
                  >
                    Porsiyona ayrı reçete yaz
                  </WriteButton>
                )}
              </div>
            </>
          )}
          {dialog !== null && (
            <RecipeDialog
              dish={data}
              recipe={dialog.recipe}
              onClose={() => setDialog(null)}
              onDone={refresh}
            />
          )}
        </div>
      )}
    </PatternState>
  );
};

export { RatioBadge, RecipeTab };
