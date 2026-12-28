import type { ProductVat } from "@handijitcom/domain-product";
import { WriteButton } from "@handijitcom/app-kit/react";
import {
  Disclosure,
  formatPercent,
  FormGrid,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";

import { Fact } from "../kit";

/** The VAT of a card as its record answers it: the rate, and where it comes from. */
type CardVat = Pick<ProductVat, "rate" | "source">;

/** The section, and what its dialog asks. */
const OTHER = { title: "Diğer bilgiler", fields: ["vat_rate"] } as const;
/** What is sold is invoiced, so one without VAT may say why. */
const SOLD_OTHER = { ...OTHER, fields: ["vat_rate", "exemption"] } as const;
/** Where a rate comes from that is not the card's own. */
const FROM: Readonly<Record<CardVat["source"], string>> = {
  card: "",
  group: ", Kurallar’dan",
  company: ", Firma ayarından",
  none: "",
};

/** What a card has that is hardly ever asked: closed until it is wanted. */
const OtherDetails = ({
  vat: { rate, source },
  onEdit,
}: {
  readonly vat: CardVat;
  readonly onEdit: () => void;
}): ReactElement => (
  <Disclosure variant="plain" summary={OTHER.title}>
    <FormGrid>
      <Fact
        label="KDV oranı"
        value={`${formatPercent(rate / 100)}${FROM[source]}`}
      />
    </FormGrid>
    <WriteButton
      type="button"
      size={UISize.SMALL}
      variant={UIVariant.GHOST}
      aria-label={`Düzenle: ${OTHER.title}`}
      onClick={onEdit}
    >
      Düzenle
    </WriteButton>
  </Disclosure>
);

export type { CardVat };
export { OTHER, OtherDetails, SOLD_OTHER };
