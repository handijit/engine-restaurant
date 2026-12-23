import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { OrderView } from "@handijitcom/engine-restaurant";
import {
  Field,
  FormGridItem,
  Input,
  ScaledInput,
  Select,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import type { Page } from "../kit";
import { PersonField } from "../parts/picker";
import { isAway } from "./order-panel";
import type { OrderWork } from "./use-order";

type Person = {
  readonly id: string;
  readonly name: string;
  readonly duty: string;
};

/** Nobody chosen; "" marks an empty box. */
const NOBODY = "none";

/** Who sits there, who serves, whose order it is, and what is said of the whole order. */
const OrderDialog = ({
  onClose,
  order,
  work,
}: {
  readonly order: OrderView;
  readonly work: OrderWork;
  readonly onClose: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const people = useLoad(
    () =>
      call<Page<Person>>("staff.employee:list", {
        filters: { active: true },
        limit: 200,
      }),
    []
  );
  const first = {
    guests: order.guests,
    waiterId: order.waiterId,
    contactId: order.contactId,
    note: order.note,
  };
  // Whose order it is was asked before the address, and stays.
  const leaves = isAway(order);
  const [form, setForm] = useState(first);
  const change = (values: Partial<typeof first>): void =>
    setForm({ ...form, ...values });
  const waiters = (people.data?.rows ?? []).filter(
    ({ duty, id }) => duty === "waiter" || id === order.waiterId
  );
  return (
    <ActionDialog
      title={`${term("order")} bilgileri`}
      description={order.name}
      submitLabel="Kaydet"
      isDirty={
        form.guests !== first.guests ||
        form.waiterId !== first.waiterId ||
        form.contactId !== first.contactId ||
        form.note !== first.note
      }
      onClose={onClose}
      onSubmit={() =>
        work.change("orders.update", {
          order: order.id,
          waiterId: form.waiterId,
          note: form.note,
          ...(leaves ? {} : { guests: form.guests, contactId: form.contactId }),
        })
      }
    >
      {() => (
        <>
          {!leaves && (
            <FormGridItem span={6}>
              <Field label="Kişi">
                {(control) => (
                  <ScaledInput
                    {...control}
                    scaleDigits={0}
                    min={1}
                    max={999}
                    value={form.guests}
                    onChange={(guests) => change({ guests })}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <FormGridItem span={leaves ? 12 : 6}>
            <Field label={leaves ? "Siparişi alan" : term("waiter")}>
              {(control) => (
                <Select
                  {...control}
                  label={leaves ? "Siparişi alan" : term("waiter")}
                  options={[
                    { value: NOBODY, label: "Seçilmedi" },
                    ...waiters.map(({ id, name }) => ({
                      value: id,
                      label: name,
                    })),
                  ]}
                  value={form.waiterId ?? NOBODY}
                  onChange={(value) =>
                    change({ waiterId: value === NOBODY ? null : value })
                  }
                />
              )}
            </Field>
          </FormGridItem>
          {!leaves && (
            <FormGridItem span={12}>
              <PersonField
                label={term("contact")}
                value={form.contactId}
                onChange={(contactId) => change({ contactId })}
                hint="Veresiye ve fatura müşterinin kartına yazılır."
              />
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <Field label="Not" hint="Mutfak fişlerinin başında yazar.">
              {(control) => (
                <Input
                  {...control}
                  value={form.note}
                  maxLength={200}
                  onChange={(event) => change({ note: event.target.value })}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

export { OrderDialog };
