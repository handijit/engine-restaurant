import { ListPage, useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import type { OrderRowView } from "@handijitcom/engine-restaurant";
import { SegmentedControl, Select } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { Route } from "../routes";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";
import { OrderTable } from "./order-table";

const STATES = [
  { value: "all", label: "Hepsi" },
  { value: "open", label: "Açık" },
  { value: "paid", label: "Ödendi" },
  { value: "refund", label: "İade" },
  { value: "cancelled", label: "İptal" },
] as const;

type State = (typeof STATES)[number]["value"];

/** Adisyonlar: the open day's orders, and those of the days before to give back or print again. */
const OrdersTab = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const [days, setDays] = useState<"today" | "all">("today");
  const [state, setState] = useState<State>("all");
  const list = useListed<OrderRowView>("orders.list", {
    input: {
      today: days === "today",
      ...(state === "all" ? {} : { status: state }),
    },
    noun: term("order").toLocaleLowerCase("tr"),
    placeholder: "Numara, masa, müşteri ya da garson ara",
  });
  return (
    <ListPage
      {...frame}
      {...list.page}
      isFiltered={list.page.isFiltered === true || state !== "all"}
      onClearFilter={() => {
        setState("all");
        list.page.onClearFilter?.();
      }}
      actions={
        <div className="restaurant-actions">
          <SegmentedControl
            label="Hangi günler"
            options={[
              { value: "today", label: "Bugün" },
              { value: "all", label: "Tüm günler" },
            ]}
            value={days}
            onChange={setDays}
          />
          <Select
            label="Durum"
            options={[...STATES]}
            value={state}
            onChange={setState}
          />
        </div>
      }
      empty={{
        title:
          days === "today" ? "Bugün henüz sipariş yok." : "Henüz sipariş yok.",
        description: "Alınan her sipariş burada görünür.",
      }}
    >
      <OrderTable
        rows={list.rows}
        hasDate={days === "all"}
        onOpen={(id) => navigation.navigate({ view: "order", id })}
      />
    </ListPage>
  );
};

export { OrdersTab };
