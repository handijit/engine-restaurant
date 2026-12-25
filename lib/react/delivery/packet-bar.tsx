import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import { DELIVERY_STATUSES } from "@handijitcom/engine-restaurant";
import type {
  DeliveryDetail,
  DeliveryStatus,
} from "@handijitcom/engine-restaurant";
import {
  Alert,
  formatPhone,
  IconButton,
  Menu,
  StatusBadge,
  Text,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { ThreeDots } from "react-bootstrap-icons";

import { moneyText, timeText } from "../kit";
import { usePacketActions } from "./actions";

const PacketStatus = ({
  isLate,
  status,
}: {
  readonly status: DeliveryStatus;
  readonly isLate: boolean;
}): ReactElement => {
  const known = DELIVERY_STATUSES.find(({ value }) => value === status);
  return (
    <>
      <StatusBadge tone={known?.tone ?? "neutral"}>{known?.label}</StatusBadge>
      {isLate && <StatusBadge tone="danger">Gecikti</StatusBadge>}
    </>
  );
};

/** The least a zone is served for, when the dishes come to less. */
const MinimumNote = ({
  dishes,
  minOrder,
}: {
  readonly minOrder: number;
  readonly dishes: number;
}): ReactElement | null =>
  dishes > 0 && dishes < minOrder ? (
    <Alert tone="warning" variant="inline">
      {`Bu bölgeye en az ${moneyText(minOrder)} sipariş alınıyor; ${moneyText(minOrder - dishes)} eksik.`}
    </Alert>
  ) : null;

/** Over an order that leaves the place: whom it goes to, where it stands and what is next. */
const PacketBar = ({
  onArrived,
  onChanged,
  onSlip,
  order,
  seen,
}: {
  readonly order: string;
  /** Changes with the order: it is read again then. */
  readonly seen: string;
  readonly onChanged: () => void;
  /** After it is with the customer. */
  readonly onArrived: () => void;
  /** Prints the slip, where the order's own panel does not offer it. */
  readonly onSlip?: () => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<DeliveryDetail>("delivery.get", { order }),
    [order, seen]
  );
  const actions = usePacketActions(() => {
    load.reload();
    onChanged();
  }, onArrived);
  if (load.data === null) return null;
  const detail = load.data;
  const { delivery } = detail;
  const next = actions.nextOf(delivery);
  const isOver =
    delivery.status === "delivered" || delivery.status === "cancelled";
  const facts = [
    delivery.phone === null ? null : formatPhone(delivery.phone),
    delivery.isPickup ? "Gel al" : delivery.address,
    delivery.addressNote,
    delivery.zone,
    delivery.channel,
    delivery.externalRef,
  ].filter(Boolean);
  const steps = [
    delivery.dueAt === null ? null : `Söz verilen ${timeText(delivery.dueAt)}`,
    delivery.courier === null ? null : `Kurye ${delivery.courier}`,
    delivery.outAt === null ? null : `Çıkış ${timeText(delivery.outAt)}`,
    delivery.deliveredAt === null
      ? null
      : `Teslim ${timeText(delivery.deliveredAt)}`,
  ].filter(Boolean);
  const items = [
    ...(isOver
      ? []
      : [
          {
            id: "edit",
            label: "Teslimat bilgileri",
            onSelect: () => actions.edit(detail),
          },
        ]),
    ...(delivery.status === "on_the_way"
      ? [
          {
            id: "message",
            label: "Mesaj yaz",
            onSelect: () => actions.message(detail),
          },
          {
            id: "courier",
            label: "Kuryeyi değiştir",
            onSelect: () => actions.giveOut(delivery),
          },
          {
            id: "returned",
            label: "Geri döndü",
            onSelect: () => actions.giveBack(delivery),
          },
        ]
      : []),
    ...(onSlip === undefined
      ? []
      : [{ id: "slip", label: "Adres fişi yazdır", onSelect: onSlip }]),
  ];
  return (
    <section className="restaurant-packet" aria-label="Teslimat">
      <div className="restaurant-packet__text">
        <strong>{delivery.contact}</strong>
        <Text>{facts.join(" · ")}</Text>
        {steps.length > 0 && <Text>{steps.join(" · ")}</Text>}
      </div>
      <div className="restaurant-actions">
        <PacketStatus status={delivery.status} isLate={delivery.isLate} />
        {next !== null && !delivery.hasUnsent && (
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            isLoading={next.isBusy}
            onClick={next.act}
          >
            {next.label}
          </WriteButton>
        )}
        {items.length > 0 && (
          <Menu
            label="Teslimat işlemleri"
            align="end"
            trigger={
              <IconButton
                label="Teslimat işlemleri"
                icon={<ThreeDots />}
                size="sm"
              />
            }
            items={items}
          />
        )}
      </div>
      <MinimumNote
        minOrder={delivery.minOrder}
        dishes={detail.order.lines.reduce(
          (sum, { isFee, total }) => (isFee ? sum : sum + total),
          0
        )}
      />
      {actions.dialog}
    </section>
  );
};

export { MinimumNote, PacketBar, PacketStatus };
