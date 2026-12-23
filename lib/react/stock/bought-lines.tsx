import type { useEngine } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { goodsLineTotal, ONE, qtyText } from "@handijitcom/engine-restaurant";
import type { PurchaseOrderDetail } from "@handijitcom/engine-restaurant";
import {
  Button,
  DataTable,
  DateField,
  Field,
  formatDate,
  formatPercent,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
  ScaledInput,
  Select,
  StatusBadge,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { moneyText } from "../kit";
import { MaterialField, QtyInput } from "./fields";
import type { MaterialRow } from "./fields";

/** The material's own unit, in a list where "" marks an empty box. */
const OWN_UNIT = "own";

/** A line of what is bought, while its paper is written. */
type Bought = {
  readonly key: number;
  readonly material: MaterialRow;
  readonly pack: string | null;
  readonly qty: number;
  readonly unitPrice: number;
  readonly vatRate: number;
  readonly expiresOn: string | null;
  /** The order's line it comes of, and how much of it is still waited for. */
  readonly ordered: { readonly line: string; readonly waiting: number } | null;
};
type Draft = {
  /** The line of the list that is written over; null: a new one. */
  readonly key: number | null;
  readonly ordered: Bought["ordered"];
  readonly material: MaterialRow | null;
  readonly pack: string | null;
  readonly qty: number | null;
  readonly unitPrice: number | null;
  readonly vatRate: number | null;
  readonly expiresOn: string;
};

const EMPTY: Draft = {
  key: null,
  ordered: null,
  material: null,
  pack: null,
  qty: null,
  unitPrice: null,
  vatRate: null,
  expiresOn: "",
};

const unitText = ({ material, pack }: Pick<Bought, "material" | "pack">) =>
  pack ?? material.unit;
const priceText = (price4: number): string =>
  moneyText(Math.round(price4 / 100));

/** What the last delivery cost, in what it is bought in now. */
const lastPrice = (
  { packs, purchase_price, vat_rate }: MaterialRow,
  pack: string | null,
  hasVat: boolean
): number | null => {
  if ((purchase_price ?? 0) === 0) return null;
  const factor = packs.find(({ name }) => name === pack)?.factor ?? ONE;
  const net = ((purchase_price ?? 0) * factor) / ONE;
  return Math.round(hasVat ? (net * (ONE + vat_rate)) / ONE : net);
};

/** What the paper being written is of. */
type PaperWords = {
  readonly qty: string;
  readonly list: string;
  readonly empty: string;
  /** Its goods are here: those with a last day to use carry it. */
  readonly hasDays: boolean;
};

const missingOf = (
  { expiresOn, material, qty, unitPrice }: Draft,
  words: PaperWords
): string | undefined =>
  material === null
    ? "Malzemeyi seçin."
    : (qty ?? 0) === 0
      ? `${words.qty}ı yazın.`
      : unitPrice === null
        ? "Birim fiyatı yazın."
        : words.hasDays && material.expires && expiresOn === ""
          ? "Son kullanma tarihini yazın."
          : undefined;

/** The line being written: a material, how much of it and for how much. */
const LineFields = ({
  draft,
  hasVat,
  onAdd,
  onChange,
  onLeave,
  words,
}: {
  readonly draft: Draft;
  readonly hasVat: boolean;
  readonly onChange: (draft: Draft) => void;
  readonly onAdd: () => void;
  readonly onLeave: () => void;
  readonly words: PaperWords;
}): ReactElement => {
  const { material, ordered, pack } = draft;
  const missing = missingOf(draft, words);
  return (
    <FormGrid>
      <FormGridItem span={6}>
        {ordered !== null && material !== null ? (
          <ReadOnlyValue label="Malzeme" value={material.name} />
        ) : (
          <MaterialField
            isBoughtOnly
            value={material}
            onChange={(chosen) => {
              // It mostly comes the way it came before: by the box.
              const first = chosen?.packs[0]?.name ?? null;
              onChange(
                chosen === null
                  ? EMPTY
                  : {
                      ...draft,
                      material: chosen,
                      pack: first,
                      unitPrice: lastPrice(chosen, first, hasVat),
                      vatRate: chosen.vat_rate,
                      expiresOn: "",
                    }
              );
            }}
          />
        )}
      </FormGridItem>
      <FormGridItem span={3}>
        <Field label="Birim">
          {(control) => (
            <Select
              {...control}
              label="Birim"
              isDisabled={material === null || ordered !== null}
              options={[
                { value: OWN_UNIT, label: material?.unit ?? "–" },
                ...(material?.packs ?? []).map(({ factor, name }) => ({
                  value: name,
                  label: `${name} (${qtyText(factor, material?.unit)})`,
                })),
              ]}
              value={pack ?? OWN_UNIT}
              onChange={(value) => {
                const chosen = value === OWN_UNIT ? null : value;
                onChange({
                  ...draft,
                  pack: chosen,
                  unitPrice:
                    material === null
                      ? null
                      : lastPrice(material, chosen, hasVat),
                });
              }}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={3}>
        <Field label={words.qty}>
          {(control) => (
            <QtyInput
              {...control}
              unit={pack ?? material?.unit ?? ""}
              value={draft.qty}
              onChange={(qty) => onChange({ ...draft, qty })}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={3}>
        <Field label={`Birim fiyat (KDV ${hasVat ? "dahil" : "hariç"})`}>
          {(control) => (
            <ScaledInput
              {...control}
              scaleDigits={4}
              minFractionDigits={2}
              suffix="TL"
              value={draft.unitPrice}
              onChange={(unitPrice) => onChange({ ...draft, unitPrice })}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={3}>
        <Field label="KDV oranı">
          {(control) => (
            <ScaledInput
              {...control}
              scaleDigits={2}
              max={ONE}
              prefix="%"
              value={draft.vatRate}
              onChange={(vatRate) => onChange({ ...draft, vatRate })}
            />
          )}
        </Field>
      </FormGridItem>
      {words.hasDays && material?.expires === true && (
        <FormGridItem span={3}>
          <Field label="Son kullanma tarihi" isRequired>
            {(control) => (
              <DateField
                {...control}
                value={draft.expiresOn}
                onChange={(event) =>
                  onChange({ ...draft, expiresOn: event.target.value })
                }
              />
            )}
          </Field>
        </FormGridItem>
      )}
      <FormGridItem span={12}>
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          disabled={missing !== undefined}
          disabledReason={missing ?? ""}
          onClick={onAdd}
        >
          {draft.key === null ? "Listeye ekle" : "Satırı değiştir"}
        </WriteButton>
        {draft.key !== null && (
          <Button type="button" variant={UIVariant.GHOST} onClick={onLeave}>
            Vazgeç
          </Button>
        )}
      </FormGridItem>
    </FormGrid>
  );
};

const totalOf = (line: Bought, hasVat: boolean): number =>
  goodsLineTotal({ ...line, pricesIncludeVat: hasVat });
const hasNoDay = (
  { expiresOn, material }: Bought,
  { hasDays }: PaperWords
): boolean => hasDays && material.expires && expiresOn === null;

/** An order's lines as the paper being written begins with them. */
const linesOf = async (
  call: ReturnType<typeof useEngine>["call"],
  { lines }: PurchaseOrderDetail,
  qtyOf: (line: PurchaseOrderDetail["lines"][number]) => number
): Promise<readonly Bought[]> =>
  Promise.all(
    lines
      .filter((line) => qtyOf(line) > 0)
      .map(async (line, key) => ({
        key,
        material: await call<MaterialRow>(
          "inventory.material:get",
          line.materialId
        ),
        pack: line.pack,
        qty: qtyOf(line),
        unitPrice: line.unitPrice,
        vatRate: line.vatRate,
        expiresOn: null,
        ordered: { line: line.id, waiting: line.waiting },
      }))
  );

type BoughtList = {
  readonly lines: readonly Bought[];
  readonly draft: Draft;
  /** Changes with every line written: the fields are drawn anew, empty. */
  readonly round: number;
  /** Writes a line, new or of the list. */
  readonly write: (draft: Draft) => void;
  readonly add: () => void;
  readonly drop: (line: Bought) => void;
};

/** The lines of what is bought, and the one being written. */
const useBoughtLines = (initial: readonly Bought[] = []): BoughtList => {
  const [lines, setLines] = useState(initial);
  const [draft, setDraft] = useState(EMPTY);
  const [round, setRound] = useState(initial.length);
  const clear = (): void => {
    setDraft(EMPTY);
    setRound(round + 1);
  };
  return {
    lines,
    draft,
    round,
    write: setDraft,
    add: () => {
      const line: Bought = {
        key: draft.key ?? round,
        material: draft.material as MaterialRow,
        pack: draft.pack,
        qty: draft.qty as number,
        unitPrice: draft.unitPrice as number,
        vatRate: draft.vatRate ?? 0,
        expiresOn: draft.expiresOn === "" ? null : draft.expiresOn,
        ordered: draft.ordered,
      };
      setLines(
        draft.key === null
          ? [...lines, line]
          : lines.map((one) => (one.key === draft.key ? line : one))
      );
      clear();
    },
    drop: ({ key }) => {
      setLines(lines.filter((line) => line.key !== key));
      // It may be the one being written over.
      if (draft.key === key) clear();
    },
  };
};

/** What is bought, line by line: the fields of one and the list of all. */
const BoughtLines = ({
  add,
  draft,
  drop,
  hasVat,
  lines,
  round,
  title,
  words,
  write,
}: BoughtList & {
  readonly title: string;
  readonly hasVat: boolean;
  readonly words: PaperWords;
}): ReactElement => {
  const total = lines.reduce((sum, line) => sum + totalOf(line, hasVat), 0);
  return (
    <>
      <ContentCard title={title}>
        <LineFields
          key={`${String(round)}-${String(draft.key)}`}
          draft={draft}
          hasVat={hasVat}
          words={words}
          onChange={write}
          onAdd={add}
          onLeave={() => write(EMPTY)}
        />
      </ContentCard>
      <TableCard
        title="Liste"
        totals={
          <TotalsList
            items={[
              {
                term: "Toplam (KDV dahil)",
                description: moneyText(total),
                isTotal: true,
              },
            ]}
          />
        }
      >
        <DataTable<Bought>
          label={words.list}
          rows={[...lines]}
          getRowKey={({ key }) => String(key)}
          emptyMessage={words.empty}
          columns={[
            {
              key: "name",
              label: "Malzeme",
              isAlwaysVisible: true,
              render: (line) => (
                <div className="restaurant-cell">
                  <span>{line.material.name}</span>
                  {line.ordered !== null && (
                    <span>{`Siparişten beklenen ${qtyText(line.ordered.waiting, unitText(line))}`}</span>
                  )}
                  {line.expiresOn !== null && (
                    <span>{`Son kullanma ${formatDate(line.expiresOn)}`}</span>
                  )}
                  {hasNoDay(line, words) && (
                    <StatusBadge tone="warning">
                      Son kullanma tarihini yazın
                    </StatusBadge>
                  )}
                </div>
              ),
            },
            {
              key: "qty",
              label: "Miktar",
              isNumeric: true,
              isAlwaysVisible: true,
              render: (line) => qtyText(line.qty, unitText(line)),
            },
            {
              key: "price",
              label: "Birim fiyat",
              isMoney: true,
              render: ({ unitPrice }) => priceText(unitPrice),
            },
            {
              key: "vat",
              label: "KDV",
              isNumeric: true,
              render: ({ vatRate }) => formatPercent(vatRate / 100),
            },
            {
              key: "total",
              label: "Tutar (KDV dahil)",
              isMoney: true,
              isAlwaysVisible: true,
              render: (line) => moneyText(totalOf(line, hasVat)),
            },
            {
              key: "drop",
              srLabel: "Çıkar",
              align: "end",
              isAlwaysVisible: true,
              render: (line) => (
                <>
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    aria-label={`Düzenle: ${line.material.name}`}
                    onClick={() =>
                      write({ ...line, expiresOn: line.expiresOn ?? "" })
                    }
                  >
                    Düzenle
                  </WriteButton>
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    aria-label={`Çıkar: ${line.material.name}`}
                    onClick={() => drop(line)}
                  >
                    Çıkar
                  </WriteButton>
                </>
              ),
            },
          ]}
        />
      </TableCard>
    </>
  );
};

export type { Bought, PaperWords };
export {
  BoughtLines,
  EMPTY,
  hasNoDay,
  lastPrice,
  linesOf,
  priceText,
  useBoughtLines,
};
