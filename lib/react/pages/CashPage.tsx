import type { Period } from "@handijitcom/app-kit";
import { ListPage, useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  REASON_KINDS,
  STOCK_EFFECTS,
  STOCK_REASONS,
  TENDER_KINDS,
} from "@handijitcom/engine-restaurant";
import type {
  ReasonKind,
  StockEffect,
  TenderKind,
} from "@handijitcom/engine-restaurant";
import { formatNumber } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";

import { ClaimsTab } from "../cash/claims-tab";
import { DayEndTab } from "../cash/day-end-tab";
import { InvoicesTab } from "../cash/invoices-tab";
import { MovementsTab } from "../cash/movements-tab";
import { OrdersTab } from "../cash/orders-tab";
import { TipsTab } from "../cash/tips-tab";
import { labelIn } from "../kit";
import { SmallList } from "../parts/small-list";
import type { CashTab, OrderState, Route } from "../routes";
import type { Frame } from "../use-listed";

type Reason = {
  readonly id: string;
  readonly version: number;
  readonly kind: ReasonKind;
  readonly label: string;
  readonly stock_effect: StockEffect;
};

const Reasons = (): ReactElement => (
  <SmallList<Reason>
    record="reason"
    channel="core.reason"
    nameOf={({ label }) => label}
    label="Nedenler"
    addLabel="Yeni neden"
    emptyMessage="Henüz neden yok. İptal, ikram ve iadede listeden seçilir."
    fields={["kind", "label", "stock_effect"]}
    columns={[
      {
        key: "label",
        label: "Neden",
        isAlwaysVisible: true,
        render: ({ label }) => label,
      },
      {
        key: "kind",
        label: "Nerede sorulur",
        render: ({ kind }) => labelIn(REASON_KINDS, kind),
      },
      {
        key: "stock_effect",
        label: "Malzemesi",
        render: ({ kind, stock_effect }) =>
          STOCK_REASONS.includes(kind)
            ? labelIn(STOCK_EFFECTS, stock_effect)
            : "–",
      },
    ]}
  />
);

type Tender = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: TenderKind;
  readonly commission: number;
  readonly opens_drawer: boolean;
};

const Tenders = (): ReactElement => (
  <SmallList<Tender>
    record="tender"
    channel="treasury.tender"
    nameOf={({ name }) => name}
    label="Ödeme türleri"
    addLabel="Yeni ödeme türü"
    emptyMessage="Henüz ödeme türü yok."
    fields={["name", "kind", "commission", "opens_drawer"]}
    columns={[
      {
        key: "name",
        isWrapped: true,
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "kind",
        label: "Tür",
        render: ({ kind }) => labelIn(TENDER_KINDS, kind),
      },
      {
        key: "commission",
        label: "Komisyon",
        isNumeric: true,
        render: ({ commission }) =>
          commission === 0 ? "–" : `%${formatNumber(commission / 100, 2)}`,
      },
      {
        key: "opens_drawer",
        label: "Çekmece",
        render: ({ opens_drawer }) => (opens_drawer ? "Açılır" : "–"),
      },
    ]}
  />
);

const TABS: readonly { readonly id: CashTab; readonly label: string }[] = [
  { id: "movements", label: "Kasa hareketleri" },
  { id: "claims", label: "Kart alacakları" },
  { id: "invoices", label: "Faturalar" },
  { id: "tips", label: "Bahşiş dağıtımı" },
  { id: "day-end", label: "Gün sonu" },
  { id: "rules", label: "Kurallar" },
];

/** Kasa: the money of the day, how it is paid and why its exceptions are made. */
const CashPage: FC<{
  readonly tab?: CashTab;
  readonly status?: OrderState | undefined;
  readonly days?: "today" | Period | undefined;
}> = ({ days, status, tab = "orders" }) => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const frame: Frame = {
    title: "Kasa",
    testId: "cash",
    tabs: {
      activeId: tab,
      onChange: (id) =>
        navigation.replace({ view: "cash", tab: id as CashTab }),
      items: [{ id: "orders", label: term("order.plural") }, ...TABS],
    },
  };
  switch (tab) {
    case "orders":
      return <OrdersTab frame={frame} status={status} days={days} />;
    case "movements":
      return <MovementsTab frame={frame} />;
    case "claims":
      return <ClaimsTab frame={frame} />;
    case "day-end":
      return <DayEndTab frame={frame} />;
    case "invoices":
      return <InvoicesTab frame={frame} />;
    case "tips":
      return <TipsTab frame={frame} />;
    case "rules":
      return (
        <ListPage
          {...frame}
          panel={
            <>
              <Tenders />
              <Reasons />
            </>
          }
        />
      );
  }
};

export { CashPage };
