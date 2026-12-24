import type { Kurus, Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import { calculateCommercialDocument } from "@handijitcom/domain-commercial-document";
import type {
  CalculationInput,
  CommercialDocument,
  DocumentCalculation,
  LineInput,
  VatCorrection,
} from "@handijitcom/domain-commercial-document";

/** A line without VAT needs its reason; the supplier's own invoice does not say it apart. */
const NO_VAT_REASON = "351";

/** What the supplier's VAT of a rate is beside the one worked out, in kuruş. */
type PurchaseCorrection = {
  readonly rate: number;
  readonly difference: number;
  /** What the lines of the rate came to when it was written: once they change it no longer holds. */
  readonly base: number;
};
type PurchaseLine = {
  readonly qty: number;
  /** `Price4`, of one of what it is bought in. */
  readonly unitPrice: number;
  readonly vatRate: number;
};
/** What a rate comes to at the end of a paper. */
type PurchaseTax = {
  readonly rate: number;
  readonly base: number;
  readonly vat: number;
};

type PurchasePaper = CalculationInput & {
  readonly vatCorrections: readonly VatCorrection[];
};
type PurchaseSums = {
  readonly lines: DocumentCalculation["result"]["lines"];
  readonly taxes: readonly PurchaseTax[];
  /** Without VAT. */
  readonly subtotal: number;
  readonly total: number;
};

/** The money of a line, as a document keeps it. */
const purchaseLine = ({
  qty,
  unitPrice,
  vatRate,
}: PurchaseLine): Pick<
  LineInput,
  "exemptionCode" | "quantity" | "unitPrice" | "vatRate"
> => ({
  quantity: qty as Qty4,
  unitPrice: unitPrice as Price4,
  vatRate: vatRate as Pct2,
  exemptionCode: vatRate === 0 ? NO_VAT_REASON : null,
});

/** What is bought as the calculation of a document takes it: the screens and the records agree. */
const purchasePaper = ({
  date,
  lines,
  pricesIncludeVat,
  vatCorrections,
}: {
  readonly date: string;
  readonly pricesIncludeVat: boolean;
  readonly lines: readonly PurchaseLine[];
  readonly vatCorrections: readonly PurchaseCorrection[];
}): PurchasePaper => ({
  date,
  pricesIncludeVat,
  lines: lines.map(purchaseLine),
  vatCorrections: vatCorrections.map(({ base, difference, rate }) => ({
    rate: rate as Pct2,
    difference: difference as Kurus,
    base: base as Kurus,
  })),
});

/** The VAT of a calculated document, a rate each. */
const purchaseTaxes = (
  taxes: CommercialDocument["taxes"]
): readonly PurchaseTax[] =>
  taxes
    .filter(({ type }) => type === "kdv")
    .map(({ amount, base, rate }) => ({
      rate: rate as number,
      base,
      vat: amount,
    }));

/** What is bought, line by line and in all. */
const purchaseSums = (paper: CalculationInput): PurchaseSums => {
  const { result, totals } = calculateCommercialDocument(paper);
  return {
    lines: result.lines,
    taxes: purchaseTaxes(result.taxes),
    subtotal: totals.subtotal as number,
    total: totals.payable as number,
  };
};

export type { PurchaseCorrection, PurchaseSums, PurchaseTax };
export { purchaseLine, purchasePaper, purchaseSums, purchaseTaxes };
