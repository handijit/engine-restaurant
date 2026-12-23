import {
  ProgramRecordDialog,
  sayError,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import type {
  EArchivePortalSheet,
  SalesInvoiceCheck,
} from "@handijitcom/domain-commercial-document";
import { SalesInvoicePage } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import { toast } from "@handijitcom/ui";
import type { FC } from "react";
import { useState } from "react";

import { CollectFor } from "../parts/collect";
import type { Route } from "../routes";

type Invoice = SalesInvoiceRow & {
  readonly version: number;
  readonly contact: string;
  readonly orderOf: {
    readonly id: string;
    readonly no: number;
    readonly name: string;
  };
};

/** Fatura: made from a paid order or from what was given back of it, with its e-document. */
const InvoicePage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print, saveFile, term } = useEngine();
  const navigation = useNavigation<Route>();
  // An act of the program's own (issued) draws the page anew.
  const [round, setRound] = useState(0);
  const [edited, setEdited] = useState<Invoice | null>(null);
  const act = async (work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  const toList = (): void =>
    navigation.navigate({ view: "cash", tab: "invoices" });
  return (
    <>
      <SalesInvoicePage<Invoice>
        key={round}
        id={id}
        onBack={toList}
        port={{
          get: async (invoice) => {
            const [row, more] = await Promise.all([
              call<Invoice>("billing.invoice:get", invoice),
              call<{
                related: NonNullable<Invoice["related"]>;
                order: Invoice["orderOf"];
              }>("billing.invoice.detail", { invoice }),
            ]);
            return { ...row, related: more.related, orderOf: more.order };
          },
          print: (record) => print({ output: OUTPUT.invoice, record }),
          check: (invoice) =>
            call<SalesInvoiceCheck>("billing.invoice.eInvoice.check", {
              invoice,
            }),
          portal: (invoice) =>
            call<EArchivePortalSheet>("billing.invoice.eArchive.portal", {
              invoice,
            }),
          // Main asks where, writes GİB's file and says its name itself.
          saveFile: async (invoice) => {
            await saveFile({
              channel: "billing.invoice.eInvoice",
              input: { invoice },
            });
            return { fileName: null };
          },
          recordEDocument: (invoice, { number, uuid }) =>
            call("billing.invoice.eDocument", {
              invoice,
              number: number ?? "",
              uuid: uuid ?? "",
            }),
        }}
        origin={({ orderOf }) => ({
          label: term("order"),
          value: `${orderOf.name}, no ${String(orderOf.no)}`,
          onOpen: () => navigation.navigate({ view: "order", id: orderOf.id }),
        })}
        onOpenInvoice={(invoice) =>
          navigation.navigate({ view: "invoice", id: invoice })
        }
        renderCollect={({ invoice, onClose, onDone }) => (
          <CollectFor
            contact={{ id: invoice.contact, name: invoice.party_name ?? "" }}
            suggested={invoice.open_amount ?? 0}
            onClose={onClose}
            onCollected={onDone}
          />
        )}
        nextStep={(invoice) =>
          invoice.status === "draft"
            ? {
                label: "Faturayı kes",
                isWrite: true,
                onClick: () =>
                  void act(async () => {
                    await call("billing.invoice.issue", {
                      invoice: id,
                      version: invoice.version,
                    });
                    toast.success("Fatura kesildi.");
                    setRound(round + 1);
                  }),
              }
            : null
        }
        actions={(invoice) =>
          invoice.status === "draft"
            ? [
                {
                  id: "edit",
                  label: "Bilgileri düzenle",
                  isWrite: true,
                  onSelect: () => setEdited(invoice),
                },
                {
                  id: "remove",
                  label: "Taslağı sil",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () =>
                    void act(async () => {
                      await call("billing.invoice:remove", {
                        id,
                        version: invoice.version,
                      });
                      toast.success(
                        "Taslak silindi; fatura siparişten yeniden kesilebilir."
                      );
                      toList();
                    }),
                },
              ]
            : []
        }
      />
      {edited === null ? null : (
        <ProgramRecordDialog
          record="invoice"
          title="Bilgileri düzenle"
          fields={["date", "note"]}
          row={edited}
          onClose={() => setEdited(null)}
          onSaved={() => {
            setEdited(null);
            setRound(round + 1);
          }}
        />
      )}
    </>
  );
};

export { InvoicePage };
