import { ListPage, Reference, useOpen } from "@handijitcom/app-kit/react";
import { useNavigation } from "@handijitcom/app-kit/react";
import { invoiceColumns } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import { DataTable } from "@handijitcom/ui";
import type { ReactElement } from "react";

import type { Route } from "../routes";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";

type InvoiceRow = SalesInvoiceRow & { readonly contact: string };

/** Faturalar: what was invoiced, with the e-document of each. */
const InvoicesTab = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const list = useListed<InvoiceRow>("billing.invoice:list", {
    noun: "fatura",
    placeholder: "Fatura no ya da ad ara",
  });
  return (
    <ListPage
      {...frame}
      {...list.page}
      empty={{
        title: "Henüz fatura yok.",
        description:
          "Fatura, ödemesi alınmış siparişin sayfasından kesilir. Fatura kesilen satışa ayrıca fiş verilmez.",
      }}
    >
      <DataTable<InvoiceRow>
        label="Faturalar"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) => navigation.navigate({ view: "invoice", id })}
        // The list comes in its own order; no heading sorts it.
        columns={invoiceColumns<InvoiceRow>().map((column) => ({
          ...column,
          isSortable: false,
          ...(column.key === "party_name"
            ? {
                render: ({ contact, party_name }: InvoiceRow) => (
                  <Reference
                    text={party_name}
                    onOpen={open("person", contact)}
                  />
                ),
              }
            : {}),
        }))}
      />
    </ListPage>
  );
};

export { InvoicesTab };
