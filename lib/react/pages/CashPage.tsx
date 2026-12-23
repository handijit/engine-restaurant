import { ListPage, useNavigation } from "@handijitcom/app-kit/react";
import { REASON_KINDS, STOCK_EFFECTS } from "@handijitcom/engine-restaurant";
import type { ReasonKind, StockEffect } from "@handijitcom/engine-restaurant";
import type { FC, ReactElement } from "react";

import { labelIn } from "../kit";
import { SmallList } from "../parts/small-list";
import type { CashTab, Route } from "../routes";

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
        key: "stock",
        label: "Malzemesi",
        render: ({ stock_effect }) => labelIn(STOCK_EFFECTS, stock_effect),
      },
    ]}
  />
);

/** Kasa: the money of the day, and the reasons its exceptions are given with. */
const CashPage: FC<{ readonly tab?: CashTab }> = ({ tab = "reasons" }) => {
  const navigation = useNavigation<Route>();
  return (
    <ListPage
      title="Kasa"
      testId="cash"
      tabs={{
        activeId: tab,
        onChange: (id) =>
          navigation.replace({ view: "cash", tab: id as CashTab }),
        items: [{ id: "reasons", label: "Nedenler" }],
      }}
      panel={<Reasons />}
    />
  );
};

export { CashPage };
