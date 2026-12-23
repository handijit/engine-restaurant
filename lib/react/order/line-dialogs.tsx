import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { COURSES, ONE } from "@handijitcom/engine-restaurant";
import type {
  OrderLine,
  OrderView,
  ReasonKind,
} from "@handijitcom/engine-restaurant";
import {
  Checkbox,
  ChipGroup,
  Field,
  FormGridItem,
  Input,
  MoneyInput,
  PercentInput,
  QuantityStepper,
  SegmentedControl,
  Select,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { moneyText } from "../kit";
import type { Page } from "../kit";
import type { OrderWork } from "./use-order";

type Reason = { readonly id: string; readonly label: string };
type Note = {
  readonly id: string;
  readonly text: string;
  /** Null: said of every dish. */
  readonly group: string | null;
};

/** What is asked with a reason: of a line, or of the whole order. */
type Exception =
  | { readonly act: "void" | "comp" | "price"; readonly line: OrderLine }
  | { readonly act: "discount"; readonly line: OrderLine | null }
  | { readonly act: "cancel"; readonly line: null };

const ACTS: Readonly<
  Record<
    Exception["act"],
    {
      readonly title: string;
      readonly submit: string;
      readonly done: string;
      readonly reason: ReasonKind;
    }
  >
> = {
  void: {
    title: "Satırı iptal et",
    submit: "İptal et",
    done: "Satır iptal edildi.",
    reason: "void",
  },
  comp: {
    title: "İkram et",
    submit: "İkram et",
    done: "İkram yazıldı.",
    reason: "comp",
  },
  price: {
    title: "Fiyatı değiştir",
    submit: "Fiyatı değiştir",
    done: "Fiyat değişti.",
    reason: "price_override",
  },
  discount: {
    title: "İndirim yap",
    submit: "İndirimi uygula",
    done: "İndirim uygulandı.",
    reason: "discount",
  },
  cancel: {
    title: "Adisyonu iptal et",
    submit: "Adisyonu iptal et",
    done: "İptal edildi.",
    reason: "cancel",
  },
};

/** A void, a gift, a discount, another price or a cancellation: how much, and why. */
const ExceptionDialog = ({
  exception: { act, line },
  onClose,
  order,
  work,
}: {
  readonly exception: Exception;
  readonly order: OrderView;
  readonly work: OrderWork;
  readonly onClose: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const { done, reason: kind, submit, title } = ACTS[act];
  const reasons = useLoad(
    () =>
      call<Page<Reason>>("core.reason:list", {
        filters: { kind: [kind] },
        limit: 100,
      }),
    [kind]
  );
  const left = Math.floor((line?.qty ?? 0) / ONE);
  const [reasonId, setReason] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [count, setCount] = useState(left);
  const [isPercent, setPercent] = useState(true);
  const [value, setValue] = useState<number | null>(
    act === "price" ? (line?.unitPrice ?? null) : null
  );
  const asksCount = (act === "void" || act === "comp") && left > 1;
  const why = { reasonId: reasonId ?? "", note };
  const part = {
    line: line?.id,
    ...(asksCount ? { qty: count * ONE } : {}),
  };
  const send = (): Promise<unknown> => {
    const say = { text: done };
    switch (act) {
      case "void":
        return work.change("orders.line.void", { ...part, ...why }, say);
      case "comp":
        return work.change("orders.line.comp", { ...part, reason: why }, say);
      case "price":
        return work.change(
          "orders.line.price",
          { line: line.id, unitPrice: value ?? 0, ...why },
          say
        );
      case "discount":
        return work.change(
          "orders.discount",
          {
            order: order.id,
            lines: line === null ? null : [line.id],
            ...(isPercent ? { percent: value ?? 0 } : { amount: value ?? 0 }),
            reason: why,
          },
          say
        );
      case "cancel":
        return work.change("orders.cancel", { order: order.id, ...why }, say);
    }
  };
  return (
    <ActionDialog
      title={act === "cancel" ? `${term("order")} iptali` : title}
      description={
        line === null
          ? `${order.name}, ${moneyText(order.total)}`
          : `${line.name}, ${moneyText(line.total)}`
      }
      submitLabel={act === "cancel" ? "İptal et" : submit}
      isDirty={reasonId !== null || note !== ""}
      fields={["reasonId", "amount", "qty"]}
      missing={
        act === "price" && value === null
          ? "Yeni fiyatı yazın."
          : act === "discount" && !value
            ? "İndirimi yazın."
            : undefined
      }
      onClose={onClose}
      onSubmit={send}
    >
      {(problem) => (
        <>
          {asksCount && (
            <FormGridItem span={12}>
              <Field label="Adet" error={problem("qty")}>
                {(control) => (
                  <QuantityStepper
                    {...control}
                    label="Adet"
                    min={1}
                    max={left}
                    value={count}
                    onChange={setCount}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          {act === "discount" && (
            <>
              <FormGridItem span={6}>
                <Field label="Nasıl">
                  {(control) => (
                    <SegmentedControl
                      {...control}
                      label="Nasıl"
                      options={[
                        { value: "percent", label: "Yüzde" },
                        { value: "amount", label: "Tutar" },
                      ]}
                      value={isPercent ? "percent" : "amount"}
                      onChange={(how) => {
                        setPercent(how === "percent");
                        setValue(null);
                      }}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={6}>
                <Field label="İndirim" isRequired error={problem("amount")}>
                  {(control) =>
                    isPercent ? (
                      <PercentInput
                        {...control}
                        value={value}
                        max={ONE}
                        onChange={setValue}
                      />
                    ) : (
                      <MoneyInput
                        {...control}
                        minorDigits={2}
                        currency="TL"
                        value={value}
                        onChange={setValue}
                      />
                    )
                  }
                </Field>
              </FormGridItem>
            </>
          )}
          {act === "price" && (
            <FormGridItem span={12}>
              <Field label="Yeni birim fiyat" isRequired>
                {(control) => (
                  <MoneyInput
                    {...control}
                    minorDigits={2}
                    currency="TL"
                    value={value}
                    onChange={setValue}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <Field label="Neden" isRequired error={problem("reasonId")}>
              {(control) => (
                <ChipGroup
                  {...control}
                  label="Neden"
                  options={(reasons.data?.rows ?? []).map(({ id, label }) => ({
                    value: id,
                    label,
                  }))}
                  value={reasonId}
                  onChange={setReason}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <Field label="Açıklama">
              {(control) => (
                <Input
                  {...control}
                  value={note}
                  maxLength={200}
                  onChange={(event) => setNote(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** A line that still waits: what is said to the kitchen, and when it is wanted. */
const LineDialog = ({
  groupId,
  line,
  onClose,
  work,
}: {
  readonly line: OrderLine;
  /** The group of its product. */
  readonly groupId: string | undefined;
  readonly work: OrderWork;
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const ready = useLoad(
    () => call<Page<Note>>("catalog.note:list", { limit: 50 }),
    []
  );
  const [form, setForm] = useState({
    note: line.note,
    course: line.course,
    held: line.held,
  });
  const isDirty =
    form.note !== line.note ||
    form.course !== line.course ||
    form.held !== line.held;
  const said = form.note
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  const names = (ready.data?.rows ?? [])
    .filter(({ group }) => group === null || group === groupId)
    .map(({ text }) => text);
  return (
    <ActionDialog
      title={line.name}
      submitLabel="Kaydet"
      isDirty={isDirty}
      onClose={onClose}
      onSubmit={() =>
        work.change("orders.line.change", { line: line.id, ...form })
      }
    >
      {() => (
        <>
          <FormGridItem span={12}>
            <Field label="Mutfağa not">
              {(control) => (
                <Input
                  {...control}
                  value={form.note}
                  maxLength={200}
                  onChange={(event) =>
                    setForm({ ...form, note: event.target.value })
                  }
                />
              )}
            </Field>
          </FormGridItem>
          {names.length > 0 && (
            <FormGridItem span={12}>
              <Field label="Hazır notlar">
                {(control) => (
                  <ChipGroup
                    {...control}
                    isMultiple
                    label="Hazır notlar"
                    options={names.map((name) => ({
                      value: name,
                      label: name,
                    }))}
                    value={said.filter((part) => names.includes(part))}
                    onChange={(chosen) =>
                      setForm({
                        ...form,
                        note: [
                          ...said.filter((part) => !names.includes(part)),
                          ...chosen,
                        ].join(", "),
                      })
                    }
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <FormGridItem span={6}>
            <Field label="Servis sırası">
              {(control) => (
                <Select
                  {...control}
                  label="Servis sırası"
                  options={COURSES.map(({ label, value }) => ({
                    value: String(value),
                    label,
                  }))}
                  value={String(form.course)}
                  onChange={(value) =>
                    setForm({ ...form, course: Number(value) })
                  }
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <Checkbox
              label="Beklet"
              hint="Mutfağa siz “sırası geldi” deyince gider."
              checked={form.held}
              onChange={(event) =>
                setForm({ ...form, held: event.target.checked })
              }
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

export type { Exception };
export { ExceptionDialog, LineDialog };
