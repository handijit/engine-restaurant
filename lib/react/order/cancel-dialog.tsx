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

const MADE = [
  { value: "made", label: "Hazırlandı" },
  { value: "not", label: "Hazırlanmadı" },
] as const;
type Made = (typeof MADE)[number]["value"];

/** Cancels the whole order: what becomes of the money taken and of the materials. */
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
  const [made, setMade] = useState<Made | null>(null);
  const [contact, setContact] = useState(order.contactId);
  // What was left on account was never taken: its debt goes with the order.
  const taken = standing(detail.data?.payments ?? [])
    .filter(({ kind }) => kind !== "credit")
    .reduce((sum, { amount, tip }) => sum + amount + tip, 0);
  const isKept = taken > 0 && money === "kept";
  const hasTaken = detail.data?.hasTaken === true;
  return (
    <ActionDialog
      title={`${term("order")} iptali`}
      description={`${order.name}, ${moneyText(order.total)}`}
      submitLabel="İptal et"
      reads={[detail]}
      isDirty={given !== NO_REASON || money !== null || made !== null}
      fields={["reasonId", "money", "contactId", "isPrepared"]}
      missing={
        taken > 0 && money === null
          ? "Alınan paranın ne olduğunu seçin."
          : isKept && contact === null
            ? "Paranın kimin hesabında kalacağını seçin."
            : hasTaken && made === null
              ? "Yemeğin hazırlanıp hazırlanmadığını seçin."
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
            ...(hasTaken ? { isPrepared: made === "made" } : {}),
            ...(isKept ? { contactId: contact } : {}),
          },
          {
            text: "İptal edildi.",
            reverse: {
              channel: "orders.cancel.reverse",
              text: "İptal geri alındı.",
            },
          }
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
          {hasTaken && (
            <FormGridItem span={12}>
              <Field
                label="Yemek hazırlanmış mıydı?"
                hint="Hazırlandıysa malzemesi fire yazılır, hazırlanmadıysa stoğa döner."
                isRequired
                error={problem("isPrepared")}
              >
                {(control) => (
                  <ChipGroup<Made>
                    {...control}
                    label="Yemek hazırlanmış mıydı?"
                    options={[...MADE]}
                    value={made}
                    onChange={setMade}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <ReasonFields
            kind="cancel"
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

export { CancelDialog };
