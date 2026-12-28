import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { PatternState, WriteButton } from "@handijitcom/app-kit/react";
import type { OrderDetail, PaymentView } from "@handijitcom/engine-restaurant";
import { Button, Modal, Text, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { moneyText } from "../kit";
import type { OrderWork } from "./use-order";

/** The payments of an order that stand. */
const standing = (payments: readonly PaymentView[]): readonly PaymentView[] =>
  payments.filter(({ isReversal, isReversed }) => !isReversal && !isReversed);

/** Alınan ödemeler: what was taken for the open order, each taken back with one press. */
const PaymentsDialog = ({
  onClose,
  order,
  work,
}: {
  readonly order: string;
  readonly work: OrderWork;
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<OrderDetail>("orders.detail", { order }),
    [order]
  );
  const rows = standing(load.data?.payments ?? []);
  return (
    <Modal
      isOpen
      size="compact"
      title="Alınan ödemeler"
      onClose={onClose}
      footer={
        <Button type="button" variant={UIVariant.SECONDARY} onClick={onClose}>
          Kapat
        </Button>
      }
    >
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
      >
        {rows.length === 0 ? (
          <Text>Bu siparişte alınmış ödeme yok.</Text>
        ) : (
          <ul className="restaurant-shares">
            {rows.map(({ amount, customer, id, share, tender, tip }) => {
              const said = [tender, customer, share].filter(Boolean).join(", ");
              return (
                <li key={id}>
                  <span>{said}</span>
                  <span>{moneyText(amount + tip)}</span>
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    aria-label={`Geri al: ${said}`}
                    onClick={async () => {
                      await work.attempt(
                        "billing.payment.reverse",
                        { payment: id },
                        { text: "Ödeme geri alındı." }
                      );
                      load.reload();
                    }}
                  >
                    Geri al
                  </WriteButton>
                </li>
              );
            })}
          </ul>
        )}
      </PatternState>
    </Modal>
  );
};

export { PaymentsDialog, standing };
