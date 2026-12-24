import { RecordListSettings } from "@handijitcom/app-kit/program-react";
import { NUMBERED_DOCUMENTS } from "@handijitcom/engine-restaurant";
import type { ReactElement } from "react";

import { labelIn } from "../kit";

/** Belge serileri: the letters the invoices are numbered under. */
const SeriesList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly version: number;
    readonly prefix: string;
    readonly name: string;
    readonly document_type: string;
    readonly is_default: boolean;
    readonly is_e_invoice: boolean;
    readonly is_active: boolean;
  }>
    record="series"
    label="Belge serileri"
    addLabel="Yeni belge serisi"
    emptyMessage="Henüz belge serisi yok."
    columns={[
      {
        key: "prefix",
        label: "Seri",
        isAlwaysVisible: true,
        render: ({ prefix }) => prefix,
      },
      { key: "name", label: "Ad", render: ({ name }) => name },
      {
        key: "document_type",
        label: "Belge türü",
        render: ({ document_type }) =>
          labelIn(NUMBERED_DOCUMENTS, document_type),
      },
      {
        key: "use",
        readOnly: "page",
        label: "Kullanımı",
        render: ({ is_active, is_default, is_e_invoice }) =>
          !is_active
            ? "Kullanımda değil"
            : is_e_invoice
              ? "e-Fatura mükelleflerine"
              : is_default
                ? "Kendiliğinden seçilir"
                : "–",
      },
    ]}
  />
);

export { SeriesList };
