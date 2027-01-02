import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type {
  OrderView,
  SaleCard,
  StampCard,
  StampHistory,
} from "@handijitcom/engine-restaurant";
import {
  DataTable,
  formatDateTime,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ChoiceDialog } from "./order/choice-dialog";
import type { OrderWork } from "./order/use-order";
import type { Route } from "./routes";
import { readOnly } from "./parts/cells";

type Stamps = {
  readonly cards: readonly StampCard[];
  readonly history: readonly StampHistory[];
};

const KINDS: Readonly<Record<StampHistory["kind"], string>> = {
  earned: "Kazanıldı",
  spent: "Ödül kullanıldı",
  given_back: "Ödül geri alındı",
  taken_back: "İade edildi",
};

const stampsText = ({ needed, stamps }: StampCard): string =>
  `${String(stamps)} / ${String(needed)} damga`;

/** The guest's cards over the order; a full one gives its gift with one press. */
const StampStrip = ({
  contact,
  order,
  work,
}: {
  readonly contact: string;
  readonly order: OrderView;
  readonly work: OrderWork;
}): ReactElement | null => {
  const { call } = useEngine();
  const [asked, setAsked] = useState<{
    readonly rule: string;
    readonly card: SaleCard;
  } | null>(null);
  const load = useLoad(
    () => call<Stamps>("loyalty.cards", { contact }),
    // A gift put on the order or taken off it changes what is left on the card.
    [contact, order.id, order.comp, order.lines.length]
  );
  const redeem = async (
    rule: string,
    line: Readonly<Record<string, unknown>>
  ): Promise<void> => {
    await work.change(
      "loyalty.redeem",
      { order: order.id, rule, line },
      { text: "Ödül eklendi." }
    );
  };
  const give = async ({ rewardId, rule }: StampCard): Promise<void> => {
    try {
      const card = await call<SaleCard>("catalog.card", { product: rewardId });
      if (card.portions.length > 1 || card.optionGroups.length > 0)
        setAsked({ rule, card });
      else await redeem(rule, { product: rewardId });
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  const cards = load.data?.cards ?? [];
  if (cards.length === 0) return null;
  return (
    <>
      <ul className="restaurant-stamps" aria-label="Damga kartları">
        {cards.map((card) => (
          <li key={card.rule}>
            <span>{`${card.name}: ${stampsText(card)}`}</span>
            {card.rewards > 0 && (
              <WriteButton
                type="button"
                size={UISize.SMALL}
                variant={UIVariant.SECONDARY}
                aria-label={`Ödülü ekle: ${card.reward}`}
                onClick={() => give(card)}
              >
                Ödülü ekle
              </WriteButton>
            )}
          </li>
        ))}
      </ul>
      {asked !== null && (
        <ChoiceDialog
          card={asked.card}
          isOne
          onAdd={(line) => redeem(asked.rule, line)}
          onClose={() => setAsked(null)}
        />
      )}
    </>
  );
};

/** Damga kartı: a customer's cards and what filled them. */
const PersonStamps = ({
  contact,
}: {
  readonly contact: string;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const load = useLoad(
    () => call<Stamps>("loyalty.cards", { contact }),
    [contact]
  );
  const { cards, history } = load.data ?? { cards: [], history: [] };
  return (
    <>
      <TableCard title="Damga kartları">
        <DataTable<StampCard>
          label="Damga kartları"
          rows={[...cards]}
          getRowKey={({ rule }) => rule}
          emptyMessage="Henüz damga tanımı yok. Kampanyalar bölümünde ekleyin."
          columns={readOnly("computed", [
            {
              key: "name",
              isWrapped: true,
              label: "Kart",
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            {
              key: "stamps",
              label: "Damga",
              isAlwaysVisible: true,
              render: stampsText,
            },
            { key: "reward", label: "Ödül", render: ({ reward }) => reward },
            {
              key: "rewards",
              label: "Kullanılabilir ödül",
              isNumeric: true,
              isAlwaysVisible: true,
              render: ({ rewards }) => String(rewards),
            },
          ])}
        />
      </TableCard>
      <TableCard title="Damga hareketleri">
        <DataTable<StampHistory>
          label="Damga hareketleri"
          rows={[...history]}
          getRowKey={({ id }) => id}
          emptyMessage="Henüz damga yok. Damga, ödeme alınınca yazılır."
          onRowActivate={({ orderId }) =>
            navigation.navigate({ view: "order", id: orderId })
          }
          columns={readOnly("log", [
            {
              key: "at",
              label: "Zaman",
              isAlwaysVisible: true,
              render: ({ at }) => formatDateTime(at),
            },
            { key: "rule", label: "Kart", render: ({ rule }) => rule },
            {
              key: "kind",
              label: "Hareket",
              isAlwaysVisible: true,
              render: ({ kind }) => KINDS[kind],
            },
            { key: "order", label: "Sipariş", render: ({ order }) => order },
            {
              key: "delta",
              label: "Damga",
              isNumeric: true,
              isAlwaysVisible: true,
              render: ({ delta }) =>
                `${delta > 0 ? "+" : "−"}${String(Math.abs(delta))}`,
            },
          ])}
        />
      </TableCard>
    </>
  );
};

export { PersonStamps, StampStrip };
