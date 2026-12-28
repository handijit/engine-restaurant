import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { OrderDetail, OrderView } from "@handijitcom/engine-restaurant";
import { ChipGroup, Field, FormGridItem } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { moneyText } from "../kit";
import { PersonField } from "../parts/picker";
import { NO_REASON, ReasonFields, reasonOf } from "../parts/reason-fields";
import { standing } from "./payments-dialog";
import type { OrderWork } from "./use-order";

const MONEY = [
  { value: "returned", label: "Geri verdim" },
  { value: "kept", label: "Hesabında kalsın" },
] as const;
type Money = (typeof MONEY)[number]["value"];

/** Cancels the whole order: what becomes of the money taken, and why when something was sent. */
const CancelDialog = ({
  onClose,
  order,
  work,
}: {
  readonly order: OrderView;
  readonly work: OrderWork;
  readonly onClose: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const detail = useLoad(
    () => call<OrderDetail>("orders.detail", { order: order.id }),
    [order.id]
  );
  const [given, setGiven] = useState(NO_REASON);
  const [money, setMoney] = useState<Money | null>(null);
  const [contact, setContact] = useState(order.contactId);
  // What was left on account was never taken: its debt goes with the order.
  const taken = standing(detail.data?.payments ?? [])
    .filter(({ kind }) => kind !== "credit")
    .reduce((sum, { amount, tip }) => sum + amount + tip, 0);
  const isKept = taken > 0 && money === "kept";
  // Only the reason says what became of what was made.
  const isSent = order.lines.some(
    ({ isFee, qty, status }) => !isFee && qty > 0 && status !== "draft"
  );
  return (
    <ActionDialog
      title={`${term("order")} iptali`}
      description={`${order.name}, ${moneyText(order.total)}`}
      submitLabel="İptal et"
      reads={[detail]}
      isDirty={given !== NO_REASON || money !== null}
      fields={["reasonId", "money", "contactId"]}
      missing={
        taken > 0 && money === null
          ? "Alınan paranın ne olduğunu seçin."
          : isKept && contact === null
            ? "Paranın kimin hesabında kalacağını seçin."
            : undefined
      }
      onClose={onClose}
      onSubmit={() =>
        work.change(
          "orders.cancel",
          {
            order: order.id,
            ...reasonOf(given),
            ...(taken > 0 ? { money } : {}),
            ...(isKept ? { contactId: contact } : {}),
          },
          { text: "İptal edildi.", reverse: "orders.cancel.reverse" }
        )
      }
    >
      {(problem) => (
        <>
          {taken > 0 && (
            <FormGridItem span={12}>
              <Field
                label={`${moneyText(taken)} alındı`}
                isRequired
                error={problem("money")}
              >
                {(control) => (
                  <ChipGroup<Money>
                    {...control}
                    label={`${moneyText(taken)} alındı`}
                    options={[...MONEY]}
                    value={money}
                    onChange={setMoney}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          {isKept && order.contactId === null && (
            <FormGridItem span={12}>
              <PersonField
                isRequired
                value={contact}
                onChange={setContact}
                error={problem("contactId")}
              />
            </FormGridItem>
          )}
          <ReasonFields
            kind="cancel"
            isRequired={isSent}
            given={given}
            onChange={setGiven}
            error={problem("reasonId")}
          />
        </>
      )}
    </ActionDialog>
  );
};

export { CancelDialog };
