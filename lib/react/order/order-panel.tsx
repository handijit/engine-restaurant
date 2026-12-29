import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  useFooterClearance,
  useReadOnly,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  courseName,
  ONE,
  ORDER_STATUSES,
  OUTPUT,
  PREP_STATUSES,
} from "@handijitcom/engine-restaurant";
import type { OrderLine, OrderView } from "@handijitcom/engine-restaurant";
import {
  EmptyState,
  formatNumber,
  StatusBadge,
  Text,
  toast,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { MenuItem } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useRef } from "react";

import { ActionsMenu } from "../parts/actions-menu";
import { usePending } from "./use-pending";
import { Dash, Plus } from "react-bootstrap-icons";

import { useKeys } from "../keys";
import { moneyText } from "../kit";
import { PersonField } from "../parts/picker";
import { StampStrip } from "../stamps";
import type { Exception } from "./line-dialogs";
import { offAgain } from "./off-dialog";
import { offRows } from "./totals";
import type { Move } from "./move-dialog";
import type { OrderWork } from "./use-order";

/** The dialog open over the order. */
type OrderDialogOf =
  | { readonly kind: "exception"; readonly of: Exception }
  | { readonly kind: "move"; readonly of: Move }
  | { readonly kind: "line"; readonly line: OrderLine }
  | { readonly kind: "cancel" | "off" | "pay" | "payments" }
  | { readonly kind: "order" };

/** An order that leaves the place stands on no table and shares no bill. */
const isAway = ({ kind }: OrderView): boolean =>
  kind === "delivery" || kind === "pickup";

const qtyText = (qty: number): string => formatNumber(qty / ONE, 2);

/** What can be done with a line, by how far it is on its way. */
const lineActions = (
  line: OrderLine,
  order: OrderView,
  work: OrderWork,
  onDialog: (dialog: OrderDialogOf) => void,
  onLabel: (line: string) => Promise<void>,
  term: (key: string) => string
): MenuItem[] => {
  const ask = (of: Exception) => (): void =>
    onDialog({ kind: "exception", of });
  const isDraft = line.status === "draft";
  return [
    ...(isDraft
      ? [
          {
            id: "edit",
            label: "Not ve servis sırası",
            onSelect: () => onDialog({ kind: "line", line }),
          },
        ]
      : []),
    ...(line.status === "ready"
      ? [
          {
            id: "served",
            label: "Servis edildi",
            onSelect: () => work.serve([line.id]),
          },
        ]
      : []),
    ...(line.isBrought && line.qty > 0
      ? [
          {
            id: "not-served",
            label: "Servis edilmedi",
            onSelect: () => work.serve([line.id], false),
          },
        ]
      : []),
    {
      id: "label",
      label: "Etiketini yazdır",
      onSelect: () => onLabel(line.id),
    },
    line.isComp
      ? {
          id: "comp",
          label: "İkramı kaldır",
          onSelect: () =>
            work.attempt(
              "orders.line.comp",
              { line: line.id, reason: null },
              { text: "İkram kaldırıldı." }
            ),
        }
      : { id: "comp", label: "İkram et", onSelect: ask({ act: "comp", line }) },
    ...(line.isComp
      ? []
      : [
          line.discount > line.campaignAmount
            ? {
                id: "discount",
                label: "İndirimi kaldır",
                onSelect: () =>
                  work.attempt(
                    "orders.discount",
                    {
                      order: order.id,
                      lines: [line.id],
                      amount: 0,
                      reason: null,
                    },
                    { text: "İndirim kaldırıldı." }
                  ),
              }
            : {
                id: "discount",
                label: "İndirim yap",
                onSelect: ask({ act: "discount", line }),
              },
          {
            id: "price",
            label: "Fiyatı değiştir",
            onSelect: ask({ act: "price", line }),
          },
        ]),
    ...(isAway(order)
      ? []
      : [
          {
            id: "move",
            label: `Başka ${term("order.to")} taşı`,
            onSelect: () =>
              onDialog({ kind: "move", of: { to: "lines", line: line.id } }),
          },
        ]),
    isDraft
      ? {
          id: "drop",
          label: "Sil",
          isDanger: true,
          onSelect: () =>
            work.attempt(
              "orders.line.drop",
              { line: line.id },
              { text: `${line.name} silindi.`, canTakeBack: true }
            ),
        }
      : {
          id: "void",
          label: "İptal et",
          isDanger: true,
          onSelect: ask({ act: "void", line }),
        },
  ];
};

const Line = ({
  line,
  onDialog,
  onLabel,
  order,
  work,
}: {
  readonly line: OrderLine;
  readonly order: OrderView;
  readonly work: OrderWork;
  readonly onDialog: (dialog: OrderDialogOf) => void;
  readonly onLabel: (line: string) => Promise<void>;
}): ReactElement => {
  const { term } = useEngine();
  const { follow, pendingOf } = usePending();
  const isGone = line.qty === 0;
  const prep = PREP_STATUSES.find(({ value }) => value === line.status);
  const details = [
    ...line.options.map(({ name }) => name),
    ...line.parts.map(({ name, options }) =>
      [name, ...options.map((option) => option.name)].join(" ")
    ),
  ];
  const name = [line.name, line.portion].filter(Boolean).join(" · ");
  return (
    <li className="restaurant-line" data-gone={isGone}>
      <div className="restaurant-line__text">
        <strong>{name}</strong>
        {details.length > 0 && <span>{details.join(", ")}</span>}
        {line.campaign !== "" && <span>{line.campaign}</span>}
        {line.note !== "" && <span>{`Not: ${line.note}`}</span>}
        {line.voided > 0 && !isGone && (
          <span>{`${qtyText(line.voided)} adet iptal edildi`}</span>
        )}
        <span className="restaurant-line__marks">
          {line.isFee ? null : isGone ? (
            <StatusBadge tone="neutral">İptal</StatusBadge>
          ) : (
            <StatusBadge
              tone={line.held ? "warning" : (prep?.tone ?? "neutral")}
            >
              {line.held ? "Bekletiliyor" : prep?.label}
            </StatusBadge>
          )}
          {line.course > 0 && <span>{courseName(line.course)}</span>}
          {line.isComp && <StatusBadge tone="info">İkram</StatusBadge>}
        </span>
      </div>
      {line.isFee ? (
        <span />
      ) : line.status === "draft" ? (
        <div className="restaurant-line__qty">
          <WriteButton
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.SECONDARY}
            aria-label={`Azalt: ${name}`}
            // eslint-disable-next-line handijit/no-dropped-press -- quick presses are all meant: the number shows them at once and none is refused
            onClick={() => void follow(line.id, -1, () => work.less(line.id))}
          >
            <Dash aria-hidden />
          </WriteButton>
          {/* Quick presses are all meant: the number shows what they come to at once. */}
          <span>
            {qtyText(Math.max(0, line.qty + pendingOf(line.id) * ONE))}
          </span>
          <WriteButton
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.SECONDARY}
            aria-label={`Artır: ${name}`}
            onClick={() =>
              // eslint-disable-next-line handijit/no-dropped-press -- quick presses are all meant: the number shows them at once and none is refused
              void follow(line.id, 1, () =>
                work.attempt("orders.line.change", {
                  line: line.id,
                  delta: ONE,
                })
              )
            }
          >
            <Plus aria-hidden />
          </WriteButton>
        </div>
      ) : (
        <div className="restaurant-line__qty">
          {/* What the kitchen has is not lessened by a press: how many, and why. */}
          {isGone ? null : (
            <WriteButton
              type="button"
              size={UISize.SMALL}
              variant={UIVariant.SECONDARY}
              aria-label={`İptal et: ${name}`}
              onClick={() =>
                onDialog({ kind: "exception", of: { act: "void", line } })
              }
            >
              <Dash aria-hidden />
            </WriteButton>
          )}
          <span>{`${qtyText(isGone ? line.voided : line.qty)} x`}</span>
        </div>
      )}
      <span className="restaurant-line__total">
        {/* What is off the whole order stands under the lines, not in them. */}
        {moneyText(line.total + line.orderOff)}
        {line.discount > 0 && !line.isComp && <s>{moneyText(line.amount)}</s>}
      </span>
      {isGone || line.isFee ? (
        <span />
      ) : (
        <ActionsMenu
          label={`İşlemler: ${name}`}
          items={lineActions(line, order, work, onDialog, onLabel, term)}
        />
      )}
    </li>
  );
};

/** The order beside the products: its lines, what they come to and what is done with it. */
const OrderPanel = ({
  hasTables,
  onBill,
  onDialog,
  opening,
  work,
}: {
  /** What stands in its place until the first dish opens it. */
  readonly opening?: ReactNode;
  /** Prints the bill the guests asked for. */
  readonly onBill: () => Promise<void>;
  readonly work: OrderWork;
  readonly hasTables: boolean;
  readonly onDialog: (dialog: OrderDialogOf) => void;
}): ReactElement => {
  const { has, print, term } = useEngine();
  // A message never lies over the buttons under the order.
  const clearance = useFooterClearance();
  const { order } = work;
  const readOnly = useReadOnly();
  const send = (id: string): Promise<void> =>
    work.attempt(
      "orders.send",
      { order: id },
      { text: `${term("sendTo")} gönderildi.` }
    );
  const billButton = useRef<HTMLButtonElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  // F4, F5 and F8 press the buttons under the order: one at work takes no second press. What cannot
  // be done now says why.
  const refusal =
    readOnly !== null
      ? readOnly.tooltip
      : order?.lines.some(({ qty }) => qty > 0) === true
        ? null
        : "Önce ürün ekleyin.";
  const unsent =
    refusal ??
    (order?.hasDrafts === true ? null : "Gönderilecek yeni ürün yok.");
  const sayWhy = (why: string) => (): void => {
    toast.warning(why);
  };
  useKeys({
    pay: refusal === null ? () => onDialog({ kind: "pay" }) : sayWhy(refusal),
    bill:
      refusal === null ? () => billButton.current?.click() : sayWhy(refusal),
    send: unsent === null ? () => sendButton.current?.click() : sayWhy(unsent),
  });
  /** The labels of an order's cups and boxes, or of one line's. */
  const printLabels = (record: string): Promise<void> =>
    print({ output: OUTPUT.cupLabel, record });
  if (order === null)
    return (
      <aside className="restaurant-order" aria-label={term("order")}>
        {opening ?? (
          <EmptyState
            title="Henüz ürün yok."
            description="Soldan bir ürüne tıklayın; ilk ürünle birlikte açılır."
          />
        )}
      </aside>
    );
  const status = ORDER_STATUSES.find(({ value }) => value === order.status);
  const facts = [
    `No ${String(order.no)}`,
    ...(order.guests === null ? [] : [`${String(order.guests)} kişi`]),
    ...(order.waiterName === null ? [] : [order.waiterName]),
    ...(order.contactName === null ? [] : [order.contactName]),
  ];
  // At a table the kitchen comes first; at the counter it is paid at once.
  const sendsFirst =
    order.hasDrafts && (order.tables.length > 0 || isAway(order));
  const isEmpty = order.lines.every(({ qty }) => qty === 0);
  const leaves = isAway(order);
  const canServe = leaves
    ? []
    : order.lines.filter((line) => line.status === "ready");
  return (
    <aside className="restaurant-order" aria-label={term("order")}>
      <header className="restaurant-order__head">
        <div>
          <strong>{order.name}</strong>
          <Text>{facts.join(" · ")}</Text>
        </div>
        <StatusBadge tone={status?.tone ?? "neutral"}>
          {status?.label}
        </StatusBadge>
        <ActionsMenu
          label={`${term("order")} işlemleri`}
          items={[
            {
              id: "order",
              label: isAway(order)
                ? "Alan kişi ve not"
                : `Kişi, ${term("waiter").toLocaleLowerCase("tr")}, müşteri ve not`,
              onSelect: () => onDialog({ kind: "order" }),
            },
            ...(order.contactId === null
              ? []
              : [
                  {
                    id: "repeat",
                    label: "Müşterinin son siparişini ekle",
                    onSelect: () => work.repeat(),
                  },
                ]),
            {
              id: "off",
              label: order.off === null ? "İskonto yap" : "İskontoyu değiştir",
              onSelect: () => onDialog({ kind: "off" }),
            },
            ...(order.off === null
              ? []
              : [
                  {
                    id: "off-remove",
                    label: "İskontoyu kaldır",
                    onSelect: () =>
                      work.attempt(
                        "orders.off",
                        { order: order.id, off: null },
                        {
                          text: "İskonto kaldırıldı.",
                          reverse: offAgain(order.off),
                        }
                      ),
                  },
                ]),
            {
              id: "labels",
              label: "Etiketleri yazdır",
              onSelect: () => printLabels(order.id),
            },
            ...(hasTables && !leaves
              ? [
                  {
                    id: "table",
                    label:
                      order.kind === "table" ? "Masa değiştir" : "Masaya al",
                    onSelect: () =>
                      onDialog({ kind: "move", of: { to: "table" } }),
                  },
                ]
              : []),
            ...(leaves
              ? []
              : [
                  {
                    id: "lines",
                    label: "Ürün taşı",
                    onSelect: () =>
                      onDialog({
                        kind: "move",
                        of: { to: "lines", line: null },
                      }),
                  },
                  {
                    id: "merge",
                    label: `Başka ${term("order.with")} birleştir`,
                    onSelect: () =>
                      onDialog({ kind: "move", of: { to: "merge" } }),
                  },
                ]),
            ...(order.paid !== 0 || order.tips !== 0
              ? [
                  {
                    id: "payments",
                    label: "Alınan ödemeler",
                    onSelect: () => onDialog({ kind: "payments" }),
                  },
                ]
              : []),
            {
              id: "cancel",
              label: `${term("order")} iptali`,
              isDanger: true,
              onSelect: () => onDialog({ kind: "cancel" }),
            },
          ]}
        />
      </header>
      {order.note !== "" && <Text>{`Not: ${order.note}`}</Text>}
      {has("loyalty") && order.contactId !== null && (
        <StampStrip contact={order.contactId} order={order} work={work} />
      )}
      {has("loyalty") && order.contactId === null && !leaves && (
        // The guest at the counter gives a phone number while the dishes are typed.
        <PersonField
          label="Damga kartı için müşteri"
          value={null}
          onChange={(contactId) =>
            void work.attempt("orders.update", { order: order.id, contactId })
          }
        />
      )}
      <ul className="restaurant-lines">
        {order.lines.map((line) => (
          <Line
            key={line.id}
            line={line}
            order={order}
            work={work}
            onDialog={onDialog}
            onLabel={printLabels}
          />
        ))}
      </ul>
      <footer ref={clearance} className="restaurant-order__foot">
        <TotalsList
          items={[
            ...offRows(order),
            {
              term: "Toplam",
              description: moneyText(order.total),
              isTotal: order.paid === 0,
            },
            ...(order.paid === 0
              ? []
              : [
                  { term: "Alınan", description: moneyText(order.paid) },
                  {
                    term: "Kalan",
                    description: moneyText(order.due),
                    isTotal: true,
                  },
                ]),
          ]}
        />
        <div className="restaurant-actions">
          {order.heldCourses.map((course) => (
            <WriteButton
              key={course}
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() =>
                work.attempt(
                  "orders.send",
                  { order: order.id, course },
                  { text: `${term("sendTo")} gönderildi.` }
                )
              }
            >
              {course === 0
                ? "Bekleyenleri gönder"
                : `${courseName(course)}: ${term("sendTo")} gönder`}
            </WriteButton>
          ))}
          {canServe.length > 0 && (
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => work.serve(canServe.map(({ id }) => id))}
            >
              Hazırlar servis edildi
            </WriteButton>
          )}
          <WriteButton
            ref={billButton}
            type="button"
            variant={UIVariant.SECONDARY}
            disabled={isEmpty}
            disabledReason="Önce ürün ekleyin."
            onClick={onBill}
          >
            {leaves ? "Adres fişi yazdır" : "Hesap yazdır"}
          </WriteButton>
          {order.hasDrafts && (
            <WriteButton
              ref={sendButton}
              type="button"
              variant={sendsFirst ? UIVariant.PRIMARY : UIVariant.SECONDARY}
              onClick={() => send(order.id)}
            >
              {`${term("sendTo")} gönder`}
            </WriteButton>
          )}
          <WriteButton
            type="button"
            variant={sendsFirst ? UIVariant.SECONDARY : UIVariant.PRIMARY}
            disabled={isEmpty}
            disabledReason="Önce ürün ekleyin."
            onClick={() => onDialog({ kind: "pay" })}
          >
            Ödeme al
          </WriteButton>
        </div>
      </footer>
    </aside>
  );
};

export type { OrderDialogOf };
export { isAway, OrderPanel };
