import { paymentBalance } from "@handijitcom/app-kit";
import { PaymentLines } from "@handijitcom/app-kit/react";
import type { PaymentRow } from "@handijitcom/app-kit/react";
import { equalParts, ONE } from "@handijitcom/engine-restaurant";
import type {
  OrderAnswer,
  OrderLine,
  OrderView,
  TenderChoice,
} from "@handijitcom/engine-restaurant";
import {
  Alert,
  Field,
  formatNumber,
  FormGridItem,
  MoneyInput,
  SegmentedControl,
  StatusBadge,
  Text,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { Stepper } from "../parts/stepper";
import { ActionDialog } from "../action-dialog";
import { moneyText } from "../kit";
import { DEBT_FIELDS, useDebt, useTendersOr } from "../parts/tender";

type Split = "amount" | "people" | "items";
type Line = PaymentRow<string>;
/** What a payment says beside its amount. */
type More = {
  readonly tip?: number | null;
  readonly share?: string;
};
type Paid = {
  readonly answer: OrderAnswer;
  /** The cash to hand back. */
  readonly change: number;
  /** Whether it was left on the customer's account: all of it, or a part. */
  readonly credit: "all" | "none" | "some";
  readonly opensDrawer: boolean;
};

const SPLITS = [
  { value: "amount", label: "Tutara göre" },
  { value: "people", label: "Kişiye göre" },
  { value: "items", label: "Ürüne göre" },
] as const;

const MOST_PEOPLE = 20;
const peopleOf = ({ guests }: OrderView): number =>
  Math.min(MOST_PEOPLE, Math.max(2, guests ?? 2));

/**
 * What is taken of each payment: change goes back out of the cash given, and a tip is no part of
 * what the order costs.
 */
const settle = (
  due: number,
  lines: readonly Line[],
  more: Readonly<Record<string, More>>,
  cash: readonly string[]
): {
  readonly change: number;
  readonly payments: readonly Readonly<Record<string, unknown>>[];
} => {
  let back = paymentBalance(due, lines, cash).change;
  let change = 0;
  const payments = lines.map(({ amount, id, method }) => {
    const { share, tip } = more[id] ?? {};
    const typed = amount ?? 0;
    const isCash = cash.includes(method);
    const over = isCash ? Math.min(back, typed) : 0;
    back -= over;
    const taken = typed - over;
    const given = Math.max(typed, taken + (tip ?? 0));
    change += isCash ? given - taken - (tip ?? 0) : 0;
    return {
      tender: method,
      amount: taken,
      ...(tip ? { tip } : {}),
      ...(isCash ? { given } : {}),
      ...(share === undefined ? {} : { share }),
    };
  });
  return { change, payments };
};

/** How much of a line nobody paid for yet. */
const unpaidOf = ({ paidQty, qty }: OrderLine): number => qty - paidQty;

/** How many of each dish are paid now, and what they come to. */
const ItemCounts = ({
  counts,
  onChange,
  order,
}: {
  readonly order: OrderView;
  readonly counts: Readonly<Record<string, number>>;
  readonly onChange: (line: string, count: number) => void;
}): ReactElement => (
  <ul className="restaurant-shares">
    {order.lines
      .filter(({ total }) => total > 0)
      .map((line) => {
        const { id, name, paidQty, portion, total } = line;
        const said = [name, portion].filter(Boolean).join(" · ");
        const most = Math.ceil(unpaidOf(line) / ONE);
        return (
          <li key={id}>
            <span>{said}</span>
            <span>{moneyText(total)}</span>
            {paidQty > 0 && (
              <StatusBadge tone="success">
                {most === 0
                  ? "Ödendi"
                  : `${formatNumber(paidQty / ONE, 2)} adedi ödendi`}
              </StatusBadge>
            )}
            {most > 0 && (
              <Stepper
                label={`Ödenen adet: ${said}`}
                min={0}
                max={most}
                value={counts[id] ?? 0}
                onChange={(count) => onChange(id, count)}
              />
            )}
          </li>
        );
      })}
  </ul>
);

const PayForm = ({
  onClose,
  onPay,
  onPaid,
  order,
  tenders,
}: {
  readonly order: OrderView;
  readonly tenders: readonly TenderChoice[];
  readonly onPay: (
    input: Readonly<Record<string, unknown>>
  ) => Promise<OrderAnswer>;
  readonly onPaid: (paid: Paid) => void;
  readonly onClose: () => void;
}): ReactElement => {
  const { due } = order;
  const first = tenders[0]?.id ?? "";
  const whole: readonly Line[] =
    due === 0 ? [] : [{ id: "first", method: first, amount: due }];
  const [split, setSplit] = useState<Split>("amount");
  const [people, setPeople] = useState(peopleOf(order));
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({});
  const [lines, setLines] = useState(whole);
  const [more, setMore] = useState<Readonly<Record<string, More>>>({});
  const debt = useDebt(order.contactId);
  const kindOf = (id: string): TenderChoice["kind"] | undefined =>
    tenders.find((tender) => tender.id === id)?.kind;
  const cash = tenders.flatMap(({ id, kind }) => (kind === "cash" ? [id] : []));

  const divide = (count: number): void => {
    setPeople(count);
    const parts = equalParts(due, count);
    setLines(
      parts.map((amount, index) => ({
        id: `person-${String(index)}`,
        method: lines[index]?.method ?? first,
        amount,
      }))
    );
    setMore(
      Object.fromEntries(
        parts.map((_, index) => [
          `person-${String(index)}`,
          { share: `${String(index + 1)}. kişi` },
        ])
      )
    );
  };
  /** The dishes counted, each with how much of it that is. */
  const chosenOf = (of: Readonly<Record<string, number>>) =>
    order.lines.flatMap((line) => {
      const count = of[line.id] ?? 0;
      return count === 0
        ? []
        : [{ line, count, qty: Math.min(count * ONE, unpaidOf(line)) }];
    });
  const worthOf = (chosen: ReturnType<typeof chosenOf>): number =>
    Math.min(
      due,
      chosen.reduce(
        (sum, { line, qty }) => sum + Math.round((line.total * qty) / line.qty),
        0
      )
    );
  const choose = (next: Readonly<Record<string, number>>): void => {
    setCounts(next);
    const chosen = chosenOf(next);
    setLines([
      {
        id: "items",
        method: lines[0]?.method ?? first,
        amount: worthOf(chosen),
      },
    ]);
    setMore({
      items: {
        ...more["items"],
        share: chosen
          .map(({ count, line }) => `${String(count)} ${line.name}`)
          .join(", ")
          .slice(0, 60),
      },
    });
  };
  const turnTo = (how: Split): void => {
    setSplit(how);
    if (how === "people") divide(people);
    else if (how === "items") choose({});
    else {
      setLines(whole);
      setMore({});
    }
  };

  const balance = paymentBalance(due, lines, cash);
  const { change, payments } = settle(due, lines, more, cash);
  const tips = lines.reduce((sum, { id }) => sum + (more[id]?.tip ?? 0), 0);
  const dishes = split === "items" ? chosenOf(counts) : [];
  /** What it was for is written on the first payment, when the dishes chosen are paid whole. */
  const items =
    dishes.length > 0 && balance.paid >= worthOf(dishes)
      ? Object.fromEntries(dishes.map(({ line, qty }) => [line.id, qty]))
      : null;
  const hasDebt = lines.some(({ method }) => kindOf(method) === "credit");
  return (
    <ActionDialog
      size="standard"
      title={`Ödeme al · ${order.name}`}
      submitLabel="Ödemeyi al"
      isDirty={debt.isDirty || lines !== whole}
      fields={DEBT_FIELDS}
      missing={
        balance.excess > 0
          ? "Yazılan ödeme kalan tutardan fazla. Fazlasını bahşiş olarak yazın."
          : due > 0 && balance.paid + tips === 0
            ? "Alınan tutarı yazın."
            : hasDebt && debt.contactId === null
              ? "Veresiye için müşteri seçin."
              : undefined
      }
      onClose={onClose}
      onSubmit={async () => {
        const answer = await onPay({
          order: order.id,
          payments:
            items === null
              ? payments
              : payments.map((payment, index) =>
                  index === 0 ? { ...payment, items } : payment
                ),
          ...(hasDebt ? debt.asked() : {}),
        });
        onPaid({
          answer,
          change,
          credit: !hasDebt
            ? "none"
            : lines.every(
                  ({ amount, method }) => !amount || kindOf(method) === "credit"
                )
              ? "all"
              : "some",
          opensDrawer: lines.some(
            ({ method }) =>
              tenders.find(({ id }) => id === method)?.opensDrawer === true
          ),
        });
      }}
    >
      {(problem) =>
        due === 0 ? (
          <FormGridItem span={12}>
            <Text>Ödenecek tutar yok; sipariş ödemesiz kapanır.</Text>
          </FormGridItem>
        ) : (
          <>
            <FormGridItem span={split === "people" ? 6 : 12}>
              <Field label="Hesabı böl">
                {(control) => (
                  <SegmentedControl
                    {...control}
                    label="Hesabı böl"
                    options={[...SPLITS]}
                    value={split}
                    onChange={turnTo}
                  />
                )}
              </Field>
            </FormGridItem>
            {split === "people" && (
              <FormGridItem span={6}>
                <Field label="Kaç kişi">
                  {(control) => (
                    <Stepper
                      {...control}
                      label="Kaç kişi"
                      min={2}
                      max={MOST_PEOPLE}
                      value={people}
                      onChange={divide}
                    />
                  )}
                </Field>
              </FormGridItem>
            )}
            {split === "items" && (
              <FormGridItem span={12}>
                <ItemCounts
                  order={order}
                  counts={counts}
                  onChange={(line, count) =>
                    choose({ ...counts, [line]: count })
                  }
                />
              </FormGridItem>
            )}
            <FormGridItem span={12}>
              <PaymentLines<string>
                total={due}
                lines={lines}
                onChange={setLines}
                methods={tenders.map(({ id, kind, name }) => ({
                  value: id,
                  label: name,
                  givesChange: kind === "cash",
                  // Each way to pay has its own account here.
                  needsBank: false,
                }))}
                detail={({ id, method }) =>
                  kindOf(method) === "credit" ? null : (
                    <div className="restaurant-tip">
                      <span>{more[id]?.share}</span>
                      <Field label="Bahşiş">
                        {(control) => (
                          <MoneyInput
                            {...control}
                            minorDigits={2}
                            currency="TL"
                            value={more[id]?.tip ?? null}
                            onChange={(tip) =>
                              setMore({ ...more, [id]: { ...more[id], tip } })
                            }
                          />
                        )}
                      </Field>
                    </div>
                  )
                }
              />
            </FormGridItem>
            {tips > 0 && (
              <FormGridItem span={12}>
                <Text>
                  {`Bahşiş ${moneyText(tips)}${change > 0 ? `, verilecek para üstü ${moneyText(change)}` : ""}. Bahşiş ciroya girmez.`}
                </Text>
              </FormGridItem>
            )}
            {hasDebt && debt.fields(problem)}
            {balance.remaining > 0 && balance.paid + tips > 0 && (
              <FormGridItem span={12}>
                <Alert tone="info" variant="inline">
                  {`${moneyText(balance.remaining)} hesapta açık kalır; kalanı sonra alırsınız.`}
                </Alert>
              </FormGridItem>
            )}
          </>
        )
      }
    </ActionDialog>
  );
};

/** Ödeme al: the whole order or a part of it, in one or more ways, with its tips and debts. */
const PayDialog = (
  props: Omit<Parameters<typeof PayForm>[0], "tenders">
): ReactElement | null => {
  const tenders = useTendersOr(props.onClose);
  return tenders.length === 0 ? null : <PayForm {...props} tenders={tenders} />;
};

export type { Paid };
export { PayDialog };
