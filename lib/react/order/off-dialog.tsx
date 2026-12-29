import type { Discount } from "@handijitcom/app-kit";
import { DiscountField } from "@handijitcom/app-kit/react";
import type { OrderOff, OrderView } from "@handijitcom/engine-restaurant";
import { Field, FormGridItem } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { moneyText } from "../kit";
import { NO_REASON, ReasonFields, reasonOf } from "../parts/reason-fields";
import type { OrderWork } from "./use-order";

/** "Geri al" of a discount: the one that was there before it. */
const offAgain = (
  off: OrderOff | null
): {
  readonly channel: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly text: string;
} => ({
  channel: "orders.off",
  input: { off },
  text: "İskonto geri alındı.",
});

/** Off the whole order: an amount, or a share that is worked out again as its lines change. */
const OffDialog = ({
  onClose,
  order,
  work,
}: {
  readonly order: OrderView;
  readonly work: OrderWork;
  readonly onClose: () => void;
}): ReactElement => {
  const [off, setOff] = useState(order.off as Discount | null);
  const [given, setGiven] = useState(NO_REASON);
  return (
    <ActionDialog
      title="Siparişe iskonto yap"
      description={`${order.name}, ${moneyText(order.total + order.offAmount)}`}
      submitLabel="İskontoyu uygula"
      isDirty={off !== order.off || given !== NO_REASON}
      fields={["off", "reasonId"]}
      missing={off === null ? "İskontoyu yazın." : undefined}
      onClose={onClose}
      onSubmit={() =>
        work.change(
          "orders.off",
          {
            order: order.id,
            off,
            reason: given.reasonId === null ? null : reasonOf(given),
          },
          { text: "İskonto uygulandı.", reverse: offAgain(order.off) }
        )
      }
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field
              label="İskonto"
              isRequired
              hint="Tutar yazın ya da yüzde için %10 yazın."
              error={problem("off")}
            >
              {(control) => (
                <DiscountField {...control} value={off} onChange={setOff} />
              )}
            </Field>
          </FormGridItem>
          <ReasonFields
            kind="discount"
            isRequired={false}
            given={given}
            onChange={setGiven}
            error={problem("reasonId")}
          />
        </>
      )}
    </ActionDialog>
  );
};

export { offAgain, OffDialog };
