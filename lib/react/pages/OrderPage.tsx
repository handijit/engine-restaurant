import { formatDateTime, formatDay } from "@handijitcom/app-kit";
import {
  ReasonDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  useOpen,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import {
  ONE,
  ORDER_KINDS,
  ORDER_STATUSES,
  OUTPUT,
} from "@handijitcom/engine-restaurant";
import type {
  OrderDetail,
  OrderLine,
  PaymentView,
} from "@handijitcom/engine-restaurant";
import {
  DataTable,
  formatNumber,
  toast,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import {
  CorrectDialog,
  InvoiceDialog,
  RefundDialog,
} from "../cash/order-dialogs";
import { usePrintPaper } from "../devices";
import { labelIn, moneyText, useRun } from "../kit";
import { CollectFor } from "../parts/collect";
import type { Route } from "../routes";
import { readOnly } from "../parts/cells";

type Dialog =
  | { readonly kind: "collect" | "invoice" | "refund" }
  | { readonly kind: "correct" | "reverse"; readonly payment: PaymentView };

const Lines = ({ order }: Pick<OrderDetail, "order">): ReactElement => (
  <TableCard
    title="Ürünler"
    totals={
      <TotalsList
        items={[
          ...(order.discount + order.comp > 0
            ? [{ term: "Ara toplam", description: moneyText(order.gross) }]
            : []),
          ...(order.discount > 0
            ? [{ term: "İndirim", description: moneyText(0 - order.discount) }]
            : []),
          ...(order.comp > 0
            ? [{ term: "İkram", description: moneyText(0 - order.comp) }]
            : []),
          {
            term: "Toplam",
            description: moneyText(order.total),
            isTotal: true,
          },
          ...(order.tips === 0
            ? []
            : [
                {
                  term: "Bahşiş (ciro dışı)",
                  description: moneyText(order.tips),
                },
              ]),
        ]}
      />
    }
  >
    <DataTable<OrderLine>
      label="Ürünler"
      rows={order.lines.filter(({ qty }) => qty !== 0)}
      getRowKey={({ id }) => id}
      emptyMessage="Ürün kalmamış."
      columns={readOnly("page", [
        {
          key: "name",
          label: "Ürün",
          isAlwaysVisible: true,
          render: ({ isComp, name, portion }) =>
            [name, portion, isComp ? "ikram" : ""].filter(Boolean).join(" · "),
        },
        {
          key: "qty",
          label: "Adet",
          isNumeric: true,
          isAlwaysVisible: true,
          render: ({ qty }) => formatNumber(qty / ONE, 2),
        },
        {
          key: "price",
          label: "Birim fiyat",
          isMoney: true,
          render: ({ unitPrice }) => moneyText(unitPrice),
        },
        {
          key: "discount",
          label: "İndirim",
          isMoney: true,
          render: ({ discount }) =>
            discount === 0 ? "–" : moneyText(discount),
        },
        {
          key: "total",
          label: "Tutar",
          isMoney: true,
          isAlwaysVisible: true,
          render: ({ total }) => moneyText(total),
        },
      ])}
    />
  </TableCard>
);

/** What was taken for it: each payment, put right or taken back while its day is open. */
const Payments = ({
  detail: { isOfToday, order, payments },
  onDialog,
}: {
  readonly detail: OrderDetail;
  readonly onDialog: (dialog: Dialog) => void;
}): ReactElement => {
  const isOpen = order.closedAt === null;
  return (
    <TableCard title="Ödemeler">
      <DataTable<PaymentView>
        label="Ödemeler"
        rows={[...payments]}
        getRowKey={({ id }) => id}
        emptyMessage="Ödeme alınmadı."
        columns={readOnly("log", [
          {
            key: "at",
            label: "Tarih",
            render: ({ at }) => formatDateTime(at),
          },
          {
            key: "tender",
            label: "Ödeme türü",
            isAlwaysVisible: true,
            render: ({ customer, isReversal, isReversed, share, tender }) =>
              [
                tender,
                customer ?? "",
                share,
                isReversal ? "geri alma" : isReversed ? "geri alındı" : "",
              ]
                .filter(Boolean)
                .join(" · "),
          },
          {
            key: "tip",
            label: "Bahşiş",
            isMoney: true,
            render: ({ tip }) => (tip === 0 ? "–" : moneyText(tip)),
          },
          {
            key: "amount",
            label: "Tutar",
            isMoney: true,
            isAlwaysVisible: true,
            render: ({ amount }) => moneyText(amount),
          },
          {
            key: "act",
            srLabel: "İşlemler",
            align: "end",
            isPrintHidden: true,
            render: (payment) => {
              const { amount, isReversal, isReversed, tender } = payment;
              // What was given back stands; only what was taken is put right.
              if (!isOfToday || isReversal || isReversed || amount < 0)
                return null;
              const name = `${tender}, ${moneyText(amount)}`;
              return (
                <div className="restaurant-actions">
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    aria-label={`Türünü düzelt: ${name}`}
                    onClick={() => onDialog({ kind: "correct", payment })}
                  >
                    Türünü düzelt
                  </WriteButton>
                  {isOpen && (
                    <WriteButton
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.GHOST}
                      aria-label={`Geri al: ${name}`}
                      onClick={() => onDialog({ kind: "reverse", payment })}
                    >
                      Geri al
                    </WriteButton>
                  )}
                </div>
              );
            },
          },
        ])}
      />
    </TableCard>
  );
};

const Refunds = ({
  refunds,
}: Pick<OrderDetail, "refunds">): ReactElement | null => {
  const navigation = useNavigation<Route>();
  return refunds.length === 0 ? null : (
    <TableCard title="İadeler">
      <DataTable<OrderDetail["refunds"][number]>
        label="İadeler"
        rows={[...refunds]}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) => navigation.navigate({ view: "order", id })}
        columns={readOnly("final", [
          {
            key: "name",
            label: "İade",
            isAlwaysVisible: true,
            render: ({ name }) => name,
          },
          {
            key: "date",
            label: "Tarih",
            render: ({ date }) => formatDay(date),
          },
          {
            key: "total",
            label: "Tutar",
            isMoney: true,
            isAlwaysVisible: true,
            render: ({ total }) => moneyText(total),
          },
        ])}
      />
    </TableCard>
  );
};

/** Bir sipariş: what was ordered, how it was paid, what came back and its invoice. */
const OrderPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const run = useRun();
  const printPaper = usePrintPaper();
  const [tab, setTab] = useState("summary");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useLoad(
    () => call<OrderDetail>("orders.detail", { order: id }),
    [id]
  );
  const back = {
    label: "Kasa",
    onClick: () => navigation.navigate({ view: "cash" }),
  };
  const detail = load.data;
  if (detail === null)
    return (
      <RecordPage
        testId="order"
        title={term("order")}
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const { invoice, order, original, owed, refunds, returnable } = detail;
  const isRefund = original !== null;
  const isPaid = order.status === "paid" && !isRefund;
  const isOpen = order.closedAt === null;
  const status = ORDER_STATUSES.find(({ value }) => value === order.status);
  const close = (): void => setDialog(null);
  const toInvoice = (to: string): void =>
    navigation.navigate({ view: "invoice", id: to });
  const draft = async (channel: string): Promise<void> => {
    if (channel === "billing.invoice.draft" && order.contactId === null) {
      setDialog({ kind: "invoice" });
      return;
    }
    const made = await run<{ id: string }>(channel, { order: id });
    if (made !== undefined) toInvoice(made.id);
  };
  const returnsInvoice = original?.hasInvoice === true && invoice === null;
  const invoiceAction: readonly RecordAction[] =
    invoice !== null
      ? [
          {
            id: "invoice",
            label: "Faturayı aç",
            onSelect: () => toInvoice(invoice.id),
          },
        ]
      : isPaid && order.total > 0
        ? [
            {
              id: "invoice",
              label: "Fatura hazırla",
              isWrite: true,
              onSelect: () => void draft("billing.invoice.draft"),
            },
          ]
        : returnsInvoice
          ? [
              {
                id: "invoice",
                label: "İade faturası hazırla",
                isWrite: true,
                onSelect: () => void draft("billing.invoice.return"),
              },
            ]
          : [];
  const canCollect = owed > 0 && order.contactId !== null;
  return (
    <>
      <RecordPage
        testId="order"
        // The name every list and account gives it, with the table it stood on.
        title={
          order.kind === "table" && !isRefund
            ? `${term("order")} ${String(order.no)} · ${order.name}`
            : order.name
        }
        reference={`No ${String(order.no)}`}
        status={{
          label: isRefund ? "İade" : (status?.label ?? ""),
          tone: isRefund ? "warning" : (status?.tone ?? "neutral"),
        }}
        meta={
          <>
            {[
              `No ${String(order.no)}`,
              formatDay(order.date),
              labelIn(ORDER_KINDS, order.kind),
              order.waiterName,
            ]
              .filter(Boolean)
              .join(" · ")}
            {order.contactId !== null && (
              <>
                {" · "}
                <Reference
                  text={order.contactName}
                  onOpen={open("person", order.contactId)}
                />
              </>
            )}
            {original !== null && (
              <>
                {" · "}
                <Reference
                  text={`${original.name}, ${formatDay(original.date)}`}
                  onOpen={open("order", original.id)}
                />
              </>
            )}
            {owed > 0 && ` · Kalan borç ${moneyText(owed)}`}
          </>
        }
        back={back}
        {...(isOpen
          ? {
              nextStep: {
                label: "Siparişi aç",
                onClick: () => {
                  const [table] = order.tables;
                  navigation.navigate(
                    table === undefined
                      ? { view: "sale", order: id }
                      : { view: "table", id: table.id }
                  );
                },
              },
            }
          : canCollect
            ? {
                nextStep: {
                  label: "Tahsil et",
                  isWrite: true,
                  onClick: () => setDialog({ kind: "collect" }),
                },
              }
            : {})}
        actions={[
          ...(order.status === "paid"
            ? [
                {
                  id: "print",
                  label: "Ödeme dökümünü yazdır",
                  onSelect: () =>
                    void printPaper({
                      output: OUTPUT.paymentSlip,
                      record: id,
                    }),
                },
              ]
            : []),
          ...invoiceAction,
          ...(isPaid && Object.values(returnable).some((qty) => qty > 0)
            ? [
                {
                  id: "refund",
                  label: "İade et",
                  isWrite: true,
                  onSelect: () => setDialog({ kind: "refund" }),
                },
              ]
            : []),
        ]}
        activeTabId={tab}
        onTabChange={setTab}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <Lines order={order} />
                <Refunds refunds={refunds} />
              </>
            ),
          },
          {
            id: "payments",
            label: "Ödemeler",
            frame: "cards",
            content: <Payments detail={detail} onDialog={setDialog} />,
          },
        ]}
      />
      {dialog?.kind === "refund" && (
        <RefundDialog
          detail={detail}
          onClose={close}
          onRefunded={(to) => navigation.navigate({ view: "order", id: to })}
        />
      )}
      {dialog?.kind === "invoice" && (
        <InvoiceDialog order={id} onClose={close} onDrafted={toInvoice} />
      )}
      {dialog?.kind === "collect" && order.contactId !== null && (
        <CollectFor
          contact={{ id: order.contactId, name: order.contactName ?? "" }}
          suggested={owed}
          onClose={close}
          onCollected={() => {
            close();
            load.reload();
          }}
        />
      )}
      {dialog?.kind === "correct" && (
        <CorrectDialog
          payment={dialog.payment}
          contactId={order.contactId}
          onClose={close}
          onDone={load.reload}
        />
      )}
      {dialog?.kind === "reverse" && (
        <ReasonDialog
          title="Ödemeyi geri al"
          description={`${dialog.payment.tender}, ${moneyText(dialog.payment.amount)}. Tutar yeniden ödenecek olur.`}
          submitLabel="Geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await call("billing.payment.reverse", {
              payment: dialog.payment.id,
              reason,
            });
            toast.success("Ödeme geri alındı.");
            close();
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { OrderPage };
