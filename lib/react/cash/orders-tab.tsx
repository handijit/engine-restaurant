import { EVERY_DAY } from "@handijitcom/app-kit";
import type { Period } from "@handijitcom/app-kit";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  PeriodPicker,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type {
  BusinessDayState,
  OrderRowView,
} from "@handijitcom/engine-restaurant";
import { Select } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { daysOf } from "../kit";
import type { OrderState, Route } from "../routes";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";
import { OrderTable } from "./order-table";

const STATES = [
  { value: "all", label: "Bütün durumlar" },
  { value: "open", label: "Açık" },
  { value: "paid", label: "Ödendi" },
  { value: "sold", label: "Satış (iade düşülmüş)" },
  { value: "refund", label: "İade" },
  { value: "cancelled", label: "İptal" },
] as const satisfies readonly { value: OrderState; label: string }[];

/** Adisyonlar: every order, the newest first; the days and the state are the user's to pick. */
const OrdersTab = ({
  days,
  frame,
  status = "all",
}: {
  readonly frame: Frame;
  readonly status?: OrderState | undefined;
  readonly days?: "today" | Period | undefined;
}): ReactElement => {
  const { call, has, lower } = useEngine();
  const navigation = useNavigation<Route>();
  // Past midnight "Bugün" is still the evening's business day.
  const day = useLoad(
    () => call<BusinessDayState>("core.businessDay.state"),
    []
  );
  const today = day.data?.date;
  const period: Period =
    days === "today"
      ? today === undefined
        ? EVERY_DAY
        : { from: today, to: today }
      : (days ?? EVERY_DAY);
  const asked = daysOf(period);
  const isEveryDay = days !== "today" && Object.keys(asked).length === 0;
  const isOneDay =
    days === "today" || (asked.from !== undefined && asked.from === asked.to);
  const input = {
    ...(days === "today" ? { today: true } : asked),
    ...(status === "all" ? {} : { status }),
  };
  const list = useListed<OrderRowView>("orders.list", {
    input,
    totals: "orders.totals",
    placeholder: `Numara, ${has("floor") ? "masa, " : ""}müşteri ya da ${lower("waiter")} ara`,
  });
  const show = (to: {
    readonly status?: OrderState;
    readonly days?: Period | undefined;
  }): void =>
    navigation.replace({ view: "cash", tab: "orders", status, days, ...to });
  return (
    <ListPage
      {...frame}
      {...list.page}
      isFiltered={
        list.page.isFiltered === true || status !== "all" || !isEveryDay
      }
      onClearFilter={() => {
        list.page.onClearFilter?.();
        show({ status: "all", days: undefined });
      }}
      actions={
        <div className="restaurant-actions">
          <PeriodPicker
            value={period}
            onChange={(chosen) => show({ days: chosen })}
            today={today}
          />
          <Select
            size="sm"
            label="Durum"
            options={[...STATES]}
            value={status}
            onChange={(chosen) => show({ status: chosen })}
          />
        </div>
      }
      empty={{
        title: "Henüz sipariş yok.",
        description: "Alınan her sipariş burada görünür.",
      }}
    >
      <OrderTable
        rows={list.rows}
        hasDate={!isOneDay}
        onChanged={list.reload}
        onOpen={(id) => navigation.navigate({ view: "order", id })}
      />
    </ListPage>
  );
};

export { OrdersTab };
