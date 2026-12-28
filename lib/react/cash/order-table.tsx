import { formatDateTime } from "@handijitcom/app-kit";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { ORDER_KINDS, ORDER_STATUSES } from "@handijitcom/engine-restaurant";
import type { OrderRowView } from "@handijitcom/engine-restaurant";
import { DataTable, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { labelIn, moneyText } from "../kit";
import { readOnly } from "../parts/cells";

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

/** Orders, each opening its page. */
const OrderTable = ({
  hasDate,
  onOpen,
  rows,
}: {
  readonly rows: readonly OrderRowView[];
  /** They are of more than one day. */
  readonly hasDate: boolean;
  readonly onOpen: (order: string) => void;
}): ReactElement => {
  const { term } = useEngine();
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
          label: "Yer",
          isAlwaysVisible: true,
          render: ({ name }) => name,
        },
        {
          key: "kind",
          label: "Tür",
          render: ({ kind }) => labelIn(ORDER_KINDS, kind),
        },
        {
          key: "who",
          label: term("contact"),
          render: ({ contactName }) => contactName ?? "–",
        },
        {
          key: "tenders",
          label: "Ödeme",
          render: ({ tenders }) => (tenders === "" ? "–" : tenders),
        },
        {
          key: "status",
          label: "Durum",
          isAlwaysVisible: true,
          render: (order) => <OrderBadge order={order} />,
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
  );
};

export { OrderBadge, orderStatus, OrderTable };
