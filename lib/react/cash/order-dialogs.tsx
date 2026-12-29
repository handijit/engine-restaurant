import { useEngine } from "@handijitcom/app-kit/program-react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import { ONE } from "@handijitcom/engine-restaurant";
import type { OrderDetail, PaymentView } from "@handijitcom/engine-restaurant";
import { Field, FormGridItem, Input, Text, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { Stepper } from "../parts/stepper";
import { ActionDialog } from "../action-dialog";
import { useDrawer } from "../devices";
import { moneyText } from "../kit";
import { PersonField } from "../parts/picker";
import { NO_REASON, ReasonFields, reasonOf } from "../parts/reason-fields";
import { DEBT_FIELDS, TenderField, useDebt, useTenders } from "../parts/tender";

/** İade et: how many of each dish come back; what is still owed goes down first. */
const RefundDialog = ({
  detail: { order, owed, returnable },
  onClose,
  onRefunded,
}: {
  readonly detail: OrderDetail;
  readonly onClose: () => void;
  /** With the order it is written on. */
  readonly onRefunded: (id: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const ask = useAccept();
  const openDrawer = useDrawer();
  const { read, tenders } = useTenders();
  const ways = tenders.filter(({ kind }) => kind !== "credit");
  const lines = order.lines.filter(({ id }) => (returnable[id] ?? 0) > 0);
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({});
  const [tender, setTender] = useState<string | null>(null);
  const [given, setGiven] = useState(NO_REASON);
  const way = ways.find(({ id }) => id === tender) ?? ways[0];
  const back = lines.flatMap((line) => {
    const qty = Math.min(
      (counts[line.id] ?? 0) * ONE,
      returnable[line.id] ?? 0
    );
    return qty === 0 ? [] : [{ line, qty }];
  });
  const amount = back.reduce(
    (sum, { line, qty }) => sum + Math.round((line.total * qty) / line.qty),
    0
  );
  const inMoney = Math.max(0, amount - owed);
  return (
    <ActionDialog
      size="standard"
      title={`İade et · ${order.name}`}
      description="İade bugüne yazılır; satışın yapıldığı günün kaydı ve belgesi değişmez."
      submitLabel="İade et"
      reads={[read]}
      isDirty={back.length > 0 || given !== NO_REASON}
      fields={["reasonId", "tender", "lines"]}
      missing={back.length === 0 ? "İade edilecek ürünü seçin." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        const input = {
          order: order.id,
          lines: back.map(({ line, qty }) => ({ line: line.id, qty })),
          tender: way?.id ?? "",
          reason: reasonOf(given),
        };
        const { id } = await ask(input, (yes) =>
          call<{ id: string }>("billing.refund", { ...input, ...yes })
        );
        toast.success(`${moneyText(amount)} iade edildi.`);
        onRefunded(id);
        if (inMoney > 0 && way?.opensDrawer === true) await openDrawer();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field label="İade edilen" isRequired error={problem("lines")}>
              {() => (
                <ul className="restaurant-shares">
                  {lines.map(({ id, name, portion }) => {
                    const most = Math.ceil((returnable[id] ?? 0) / ONE);
                    const said = [name, portion].filter(Boolean).join(" · ");
                    return (
                      <li key={id}>
                        <span>{said}</span>
                        <span>{`en çok ${String(most)}`}</span>
                        <Stepper
                          label={`İade adedi: ${said}`}
                          min={0}
                          max={most}
                          value={counts[id] ?? 0}
                          onChange={(count) =>
                            setCounts({ ...counts, [id]: count })
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <Text>
              {owed > 0 && amount > 0
                ? `İade ${moneyText(amount)}: ${moneyText(amount - inMoney)} müşterinin borcundan düşer, ${moneyText(inMoney)} para olarak verilir.`
                : `İade tutarı ${moneyText(amount)}.`}
            </Text>
          </FormGridItem>
          {(inMoney > 0 || owed === 0) && (
            <TenderField
              label="Para nasıl verilecek"
              tenders={ways}
              value={way?.id ?? null}
              onChange={setTender}
              error={problem("tender")}
            />
          )}
          <ReasonFields
            kind="refund"
            given={given}
            onChange={setGiven}
            error={problem("reasonId")}
          />
        </>
      )}
    </ActionDialog>
  );
};

/** Ödeme türünü düzelt: it was paid another way than it was written. */
const CorrectDialog = ({
  contactId,
  onClose,
  onDone,
  payment,
}: {
  readonly payment: PaymentView;
  /** The order's customer. */
  readonly contactId: string | null;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const { read, tenders } = useTenders();
  const [tender, setTender] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const debt = useDebt(contactId);
  const isDebt = tenders.find(({ id }) => id === tender)?.kind === "credit";
  return (
    <ActionDialog
      title="Ödeme türünü düzelt"
      description={`${payment.tender}, ${moneyText(payment.amount + payment.tip)}`}
      submitLabel="Düzelt"
      reads={[read]}
      isDirty={tender !== null || reason !== ""}
      fields={["tender", "reason", ...DEBT_FIELDS]}
      missing={tender === null ? "Doğru ödeme türünü seçin." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        await call("billing.payment.correct", {
          payment: payment.id,
          tender,
          reason,
          ...(isDebt ? debt.asked() : {}),
        });
        toast.success("Ödeme türü düzeltildi.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <TenderField
            label="Doğrusu"
            tenders={tenders.filter(({ id }) => id !== payment.tenderId)}
            value={tender}
            onChange={setTender}
            error={problem("tender")}
          />
          {isDebt && debt.fields(problem)}
          <FormGridItem span={12}>
            <Field label="Neden" isRequired error={problem("reason")}>
              {(control) => (
                <Input
                  {...control}
                  value={reason}
                  maxLength={300}
                  onChange={(event) => setReason(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** Fatura hazırla: whom it is written to, the order's customer unless another is chosen. */
const InvoiceDialog = ({
  onClose,
  onDrafted,
  order,
}: {
  readonly order: Pick<
    OrderDetail["order"],
    "contactId" | "contactName" | "id"
  >;
  readonly onClose: () => void;
  readonly onDrafted: (invoice: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [contact, setContact] = useState(order.contactId);
  const isOther = order.contactId !== null && contact !== order.contactId;
  return (
    <ActionDialog
      title="Fatura hazırla"
      description="Fatura müşterinin kartındaki ad, adres ve vergi bilgisiyle kesilir."
      submitLabel="Taslağı hazırla"
      isDirty={contact !== order.contactId}
      fields={["contact"]}
      missing={contact === null ? "Müşteriyi seçin." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        const { id } = await call<{ id: string }>("billing.invoice.draft", {
          order: order.id,
          contact,
        });
        onDrafted(id);
      }}
    >
      {(problem) => (
        <FormGridItem span={12}>
          <PersonField
            isRequired
            value={contact}
            onChange={setContact}
            error={problem("contact")}
          />
          {isOther && contact !== null && (
            <Text>{`Siparişin borcu ve ödemesi ${order.contactName ?? ""} hesabında kalır.`}</Text>
          )}
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

export { CorrectDialog, InvoiceDialog, RefundDialog };
