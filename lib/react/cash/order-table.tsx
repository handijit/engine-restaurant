import { formatDateTime } from "@handijitcom/app-kit";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { ORDER_KINDS, ORDER_STATUSES } from "@handijitcom/engine-restaurant";
import type { OrderRowView } from "@handijitcom/engine-restaurant";
import { DataTable, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { labelIn, moneyText } from "../kit";
import { readOnly } from "../parts/cells";

/** Where an order stands, in its colour; one that gives back says so. */
const OrderBadge = ({
  order: { isRefund, status },
}: {
  readonly order: Pick<OrderRowView, "isRefund" | "status">;
}): ReactElement => {
  const found = ORDER_STATUSES.find(({ value }) => value === status);
  return isRefund ? (
    <StatusBadge tone="warning">İade</StatusBadge>
  ) : (
    <StatusBadge tone={found?.tone ?? "neutral"}>{found?.label}</StatusBadge>
  );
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

export { OrderBadge, OrderTable };
