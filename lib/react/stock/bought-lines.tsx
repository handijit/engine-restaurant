import type { useEngine } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { VatSection } from "@handijitcom/domain-commercial-document/react";
import {
  ONE,
  purchasePaper,
  purchaseSums,
  qtyText,
} from "@handijitcom/engine-restaurant";
import type {
  PurchaseCorrection,
  PurchaseOrderDetail,
  PurchaseTax,
} from "@handijitcom/engine-restaurant";
import {
  DataTable,
  DateField,
  Field,
  formatDate,
  formatPercent,
  FormGrid,
  FormGridItem,
  ScaledInput,
  Select,
  StatusBadge,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableCellEdit } from "@handijitcom/ui";
import { dateCell, numberCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { moneyText } from "../kit";
import { editIn, readOnly } from "../parts/cells";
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
  readonly material: MaterialRow | null;
  readonly pack: string | null;
  readonly qty: number | null;
  readonly unitPrice: number | null;
  readonly expiresOn: string;
};

const EMPTY: Draft = {
  material: null,
  pack: null,
  qty: null,
  unitPrice: null,
  expiresOn: "",
};

const NONE: readonly PurchaseCorrection[] = [];
/** The most one line takes (`Qty4`). */
const MOST_BOUGHT = 100_000_000_000;
/** What is bought is always a material, whose card has its rate. */
const EVERY_LINE = (): boolean => true;

type Write<Row, Value> = (
  row: Row,
  value: Value
) => Promise<string | null> | null;
/** How much is bought, in what it is bought in. */
const boughtQtyCell = <Row extends { readonly qty: number }>(
  unit: string,
  onSave: Write<Row, number>
): DataTableCellEdit<Row> =>
  numberCell({
    scaleDigits: 4,
    suffix: unit,
    max: MOST_BOUGHT,
    value: ({ qty }) => qty,
    onSave: (row, qty) =>
      (qty ?? 0) === 0
        ? Promise.resolve("Miktarı yazın.")
        : onSave(row, qty as number),
  });
/** For how much each is bought. */
const boughtPriceCell = <Row extends { readonly unitPrice: number }>(
  onSave: Write<Row, number>
): DataTableCellEdit<Row> =>
  numberCell({
    scaleDigits: 4,
    minFractionDigits: 2,
    suffix: "TL",
    value: ({ unitPrice }) => unitPrice,
    onSave: (row, unitPrice) =>
      unitPrice === null
        ? Promise.resolve("Birim fiyatı yazın.")
        : onSave(row, unitPrice),
  });

const unitText = ({ material, pack }: Pick<Bought, "material" | "pack">) =>
  pack ?? material.unit;
const priceText = (price4: number): string =>
  moneyText(Math.round(price4 / 100));

/** What the last delivery cost, in what it is bought in now. */
const lastPrice = (
  { packs, purchase_price, vat }: MaterialRow,
  pack: string | null,
  hasVat: boolean
): number | null => {
  if ((purchase_price ?? 0) === 0) return null;
  const factor = packs.find(({ name }) => name === pack)?.factor ?? ONE;
  const net = ((purchase_price ?? 0) * factor) / ONE;
  return Math.round(hasVat ? (net * (ONE + vat.rate)) / ONE : net);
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
  words,
}: {
  readonly draft: Draft;
  readonly hasVat: boolean;
  readonly onChange: (draft: Draft) => void;
  readonly onAdd: () => void;
  readonly words: PaperWords;
}): ReactElement => {
  const { material, pack } = draft;
  const missing = missingOf(draft, words);
  return (
    <FormGrid>
      <FormGridItem span={6}>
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
                    expiresOn: "",
                  }
            );
          }}
        />
      </FormGridItem>
      <FormGridItem span={3}>
        <Field label="Birim">
          {(control) => (
            <Select
              {...control}
              label="Birim"
              isDisabled={material === null}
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
          Listeye ekle
        </WriteButton>
      </FormGridItem>
    </FormGrid>
  );
};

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
  readonly corrections: readonly PurchaseCorrection[];
  readonly draft: Draft;
  /** Changes with every line added: the fields are drawn anew, empty. */
  readonly round: number;
  readonly write: (draft: Draft) => void;
  readonly add: () => void;
  readonly change: (line: Bought, values: Partial<Bought>) => void;
  /** The VAT as the end of the paper has it: a rate for each line, and the supplier's own sums. */
  readonly tax: (
    rates: readonly number[],
    corrections: readonly PurchaseCorrection[]
  ) => void;
  readonly drop: (line: Bought) => void;
};

/** The lines of what is bought, and the one being written. */
const useBoughtLines = (
  initial: readonly Bought[] = [],
  corrected: readonly PurchaseCorrection[] = NONE
): BoughtList => {
  const [lines, setLines] = useState(initial);
  const [corrections, setCorrections] = useState(corrected);
  const [draft, setDraft] = useState(EMPTY);
  const [round, setRound] = useState(initial.length);
  return {
    lines,
    corrections,
    draft,
    round,
    write: setDraft,
    add: () => {
      const material = draft.material as MaterialRow;
      setLines([
        ...lines,
        {
          key: round,
          material,
          pack: draft.pack,
          qty: draft.qty as number,
          unitPrice: draft.unitPrice as number,
          vatRate: material.vat.rate,
          expiresOn: draft.expiresOn === "" ? null : draft.expiresOn,
          ordered: null,
        },
      ]);
      setDraft(EMPTY);
      setRound(round + 1);
    },
    change: ({ key }, values) =>
      setLines(
        lines.map((line) => (line.key === key ? { ...line, ...values } : line))
      ),
    tax: (rates, next) => {
      setLines(
        lines.map((line, at) => ({ ...line, vatRate: rates[at] as number }))
      );
      setCorrections(next);
    },
    drop: ({ key }) => setLines(lines.filter((line) => line.key !== key)),
  };
};

/** What a paper comes to: without VAT, its VAT, by rate when there are several, and with it. */
const PaperTotals = ({
  subtotal,
  taxes,
  total,
}: {
  readonly subtotal: number;
  readonly taxes: readonly PurchaseTax[];
  readonly total: number;
}): ReactElement => {
  const withVat = taxes.filter(({ vat }) => vat > 0);
  return (
    <TotalsList
      items={[
        { term: "Ara toplam", description: moneyText(subtotal) },
        ...(withVat.length > 1
          ? withVat.map(({ rate, vat }) => ({
              term: `KDV ${formatPercent(rate / 100)}`,
              description: moneyText(vat),
            }))
          : [{ term: "KDV", description: moneyText(total - subtotal) }]),
        {
          term: "Toplam (KDV dahil)",
          description: moneyText(total),
          isTotal: true,
        },
      ]}
    />
  );
};

/** What is bought, line by line: the fields of one, the list of all and the VAT at its end. */
const BoughtLines = ({
  add,
  change,
  corrections,
  date,
  draft,
  drop,
  hasVat,
  lines,
  round,
  tax,
  title,
  words,
  write,
}: BoughtList & {
  readonly title: string;
  /** The paper's day: the rates in force are that day's. */
  readonly date: string;
  readonly hasVat: boolean;
  readonly words: PaperWords;
}): ReactElement => {
  const paper = purchasePaper({
    date,
    pricesIncludeVat: hasVat,
    lines,
    vatCorrections: corrections,
  });
  const sums = purchaseSums(paper);
  return (
    <>
      <ContentCard title={title}>
        <LineFields
          key={round}
          draft={draft}
          hasVat={hasVat}
          words={words}
          onChange={write}
          onAdd={add}
        />
      </ContentCard>
      <TableCard title="Liste">
        <DataTable<Bought>
          label={words.list}
          rows={[...lines]}
          getRowKey={({ key }) => String(key)}
          emptyMessage={words.empty}
          columns={readOnly("computed", [
            {
              key: "name",
              isWrapped: true,
              label: "Malzeme",
              readOnly: "page",
              isAlwaysVisible: true,
              render: (line) => (
                <div className="restaurant-cell">
                  <span>{line.material.name}</span>
                  {line.ordered !== null && (
                    <span>{`Siparişten beklenen ${qtyText(line.ordered.waiting, unitText(line))}`}</span>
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
              edit: {
                draw: (slot) =>
                  boughtQtyCell<Bought>(unitText(slot.row), (line, qty) => {
                    change(line, { qty });
                    return null;
                  }).draw(slot),
              },
            },
            {
              key: "price",
              label: `Birim fiyat (KDV ${hasVat ? "dahil" : "hariç"})`,
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ unitPrice }) => priceText(unitPrice),
              edit: boughtPriceCell<Bought>((line, unitPrice) => {
                change(line, { unitPrice });
                return null;
              }),
            },
            ...(words.hasDays && lines.some(({ material }) => material.expires)
              ? [
                  {
                    key: "expiresOn",
                    label: "Son kullanma",
                    isAlwaysVisible: true,
                    render: ({ expiresOn }: Bought) =>
                      expiresOn === null ? "–" : formatDate(expiresOn),
                    edit: editIn<Bought>(
                      dateCell({
                        value: ({ expiresOn }) => expiresOn,
                        onSave: (line, expiresOn) => {
                          change(line, { expiresOn });
                          return null;
                        },
                      }),
                      ({ material }) => material.expires
                    ),
                  },
                ]
              : []),
            {
              key: "amount",
              label: "Tutar",
              isMoney: true,
              isAlwaysVisible: true,
              render: (line) =>
                moneyText(sums.lines[lines.indexOf(line)]?.base ?? 0),
            },
            {
              key: "drop",
              srLabel: "Çıkar",
              align: "end",
              isAlwaysVisible: true,
              render: (line) => (
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  aria-label={`Çıkar: ${line.material.name}`}
                  onClick={() => drop(line)}
                >
                  Çıkar
                </WriteButton>
              ),
            },
          ])}
        />
      </TableCard>
      {lines.length > 0 && (
        <ContentCard title="KDV ve toplam">
          <VatSection
            isSupplier
            hasReasons={false}
            isCarded={EVERY_LINE}
            isInTotals
            nameOf={(_line, index) => lines[index]?.material.name ?? ""}
            value={paper}
            onChange={(next) =>
              tax(
                next.lines.map(({ vatRate }) => vatRate as number),
                next.vatCorrections
              )
            }
          />
          <PaperTotals
            subtotal={sums.subtotal}
            taxes={sums.taxes}
            total={sums.total}
          />
        </ContentCard>
      )}
    </>
  );
};

export type { Bought, PaperWords };
export {
  BoughtLines,
  boughtPriceCell,
  boughtQtyCell,
  EMPTY,
  hasNoDay,
  lastPrice,
  linesOf,
  PaperTotals,
  priceText,
  useBoughtLines,
};
