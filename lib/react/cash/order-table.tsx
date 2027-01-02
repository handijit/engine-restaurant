import { discountText, formatDateTime } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { discountCell } from "@handijitcom/app-kit/react";
import { ORDER_KINDS, ORDER_STATUSES } from "@handijitcom/engine-restaurant";
import type { OrderRowView } from "@handijitcom/engine-restaurant";
import { DataTable, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { labelIn, moneyText } from "../kit";
import { readOnly, useCellWrite } from "../parts/cells";

type Status = {
  readonly label: string;
  readonly tone: (typeof ORDER_STATUSES)[number]["tone"] | "warning";
};

/** Where an order stands, in its colour; one that gives back, or is still owed, says so. */
const orderStatus = ({
  isRefund,
  owed,
  status,
}: Pick<OrderRowView, "isRefund" | "owed" | "status">): Status => {
  if (isRefund)
    return status === "cancelled"
      ? { label: "İade geri alındı", tone: "neutral" }
      : { label: "İade", tone: "warning" };
  if (status === "paid" && owed > 0)
    return { label: "Veresiye", tone: "warning" };
  const { label, tone } = ORDER_STATUSES.find(
    ({ value }) => value === status
  ) as Status;
  return { label, tone };
};
const OrderBadge = ({
  order,
}: {
  readonly order: Parameters<typeof orderStatus>[0];
}): ReactElement => {
  const { label, tone } = orderStatus(order);
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
};

/** An amount of a list, or what stands for none. */
const sumText = (kurus: number): string =>
  kurus === 0 ? "–" : moneyText(kurus);

/** Orders, each opening its page; what is off an open one is typed in its row. */
const OrderTable = ({
  hasDate,
  onChanged,
  onOpen,
  rows,
}: {
  readonly rows: readonly OrderRowView[];
  /** They are of more than one day. */
  readonly hasDate: boolean;
  readonly onOpen: (order: string) => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { term } = useEngine();
  const save = useCellWrite();
  return (
    <DataTable<OrderRowView>
      label={term("order.plural")}
      rows={[...rows]}
      getRowKey={({ id }) => id}
      onRowActivate={({ id }) => onOpen(id)}
      columns={readOnly("page", [
        {
          key: "no",
          label: "No",
          isNumeric: true,
          isAlwaysVisible: true,
          render: ({ no }) => String(no),
        },
        {
          key: "at",
          label: hasDate ? "Açılış" : "Saat",
          render: ({ openedAt }) =>
            hasDate
              ? formatDateTime(openedAt)
              : formatDateTime(openedAt).slice(-5),
        },
        {
          key: "name",
          isWrapped: true,
          label: "Yer",
          isAlwaysVisible: true,
          render: ({ name }) => name,
        },
        {
          key: "work",
          isWrapped: true,
          label: "Ne istendi",
          render: ({ work }) => (work === "" ? "–" : work),
        },
        {
          key: "total",
          label: "Tutar",
          isMoney: true,
          isAlwaysVisible: true,
          render: ({ total }) => sumText(total),
        },
        {
          key: "received",
          label: "Ödenen",
          isMoney: true,
          render: ({ received }) => sumText(received),
        },
        {
          key: "left",
          label: "Kalan",
          isMoney: true,
          render: ({ left }) => sumText(left),
        },
        {
          key: "status",
          label: "Durum",
          isAlwaysVisible: true,
          render: (order) => <OrderBadge order={order} />,
        },
        {
          key: "kind",
          label: "Tür",
          render: ({ kind }) => labelIn(ORDER_KINDS, kind),
        },
        {
          key: "who",
          isWrapped: true,
          label: term("contact"),
          render: ({ contactName }) => contactName ?? "–",
        },
        {
          key: "waiter",
          isWrapped: true,
          label: term("waiter"),
          render: ({ waiterName }) => waiterName ?? "–",
        },
        {
          key: "guests",
          label: "Kişi",
          isNumeric: true,
          render: ({ guests }) => (guests === null ? "–" : String(guests)),
        },
        {
          key: "tenders",
          label: "Ödeme",
          render: ({ tenders }) => (tenders === "" ? "–" : tenders),
        },
        {
          key: "off",
          label: "İskonto",
          align: "end",
          render: ({ off }) => discountText(off as Discount | null) || "–",
          edit: discountCell<OrderRowView>({
            value: ({ off }) => off as Discount | null,
            canEdit: ({ closedAt }) => closedAt === null,
            onSave: ({ id }, off) =>
              save("orders.off", { order: id, off }, onChanged),
          }),
        },
        {
          key: "note",
          isWrapped: true,
          label: "Not",
          render: ({ note }) => (note === "" ? "–" : note),
        },
      ])}
    />
  );
};

export { OrderBadge, orderStatus, OrderTable };
