import {
  ProgramRecordDialog,
  readAll,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import type {
  CourierState,
  DeliveryDetail,
  DeliveryView,
  OrderAnswer,
  OrderView,
} from "@handijitcom/engine-restaurant";
import {
  ChipGroup,
  Field,
  FormGridItem,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { useDrawer, usePrintSlips } from "../devices";
import { moneyText, useRun, useWrite } from "../kit";
import { PayDialog } from "../order/pay-dialog";
import { Message } from "../parts/message";
import { useDestination } from "./destination";

type Packet = Pick<
  DeliveryView,
  "contact" | "courierId" | "isPickup" | "no" | "orderId" | "phone" | "status"
>;
type Dialog =
  | { readonly kind: "out"; readonly packet: Packet }
  | { readonly kind: "pay"; readonly order: OrderView }
  | { readonly kind: "edit"; readonly detail: DeliveryDetail }
  | { readonly kind: "message"; readonly detail: DeliveryDetail };
type PacketActions = {
  /** What is done with it next; null when nothing is. */
  readonly nextOf: (packet: Packet) => {
    readonly label: string;
    readonly act: () => void;
    /** It was pressed and has not answered yet. */
    readonly isBusy: boolean;
  } | null;
  readonly giveOut: (packet: Packet) => void;
  readonly giveBack: (packet: Packet) => Promise<void>;
  readonly edit: (detail: DeliveryDetail) => void;
  readonly message: (detail: DeliveryDetail) => void;
  /** The dialog that is open. */
  readonly dialog: ReactElement | null;
};

/** Kuryeye ver: who takes it, and what else they take along. */
const OutDialog = ({
  onClose,
  onDone,
  packet,
}: {
  readonly packet: Packet;
  readonly onDone: () => void;
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const write = useWrite();
  const [chosen, setChosen] = useState<string | null>(null);
  const [others, setOthers] = useState<string[]>([]);
  const [isAdding, setAdding] = useState(false);
  const load = useLoad(async () => {
    const [{ couriers }, waiting] = await Promise.all([
      call<CourierState>("delivery.couriers"),
      readAll<DeliveryView>(call, "delivery.list", { tab: "preparing" }),
    ]);
    return {
      couriers,
      waiting: waiting.filter(
        ({ hasUnsent, isPickup, orderId }) =>
          !isPickup && !hasUnsent && orderId !== packet.orderId
      ),
    };
  }, [packet.orderId]);
  const couriers = load.data?.couriers ?? [];
  // Where there is one courier there is nothing to choose.
  const courier =
    chosen ?? (couriers.length === 1 ? (couriers[0]?.id ?? null) : null);
  return (
    <ActionDialog
      title="Kuryeye ver"
      description={`Sipariş ${String(packet.no)}, ${packet.contact}`}
      submitLabel="Kuryeye ver"
      reads={[load]}
      isDirty={chosen !== null || others.length > 0}
      missing={courier === null ? "Kuryeyi seçin." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        await write(
          "delivery.out",
          { orders: [packet.orderId, ...others], courier },
          {
            done: `Kuryeye verildi: ${couriers.find(({ id }) => id === courier)?.name ?? ""}.`,
            onUndone: onDone,
          }
        );
        onDone();
      }}
    >
      {() => (
        <>
          <FormGridItem span={12}>
            <div className="restaurant-person">
              <Field
                label="Kurye"
                isRequired
                {...(load.data !== null && couriers.length === 0
                  ? { hint: "Henüz kurye yok; ekleyin." }
                  : {})}
              >
                {(control) => (
                  <ChipGroup
                    {...control}
                    label="Kurye"
                    options={couriers.map(({ id, name, onTheWay }) => ({
                      value: id,
                      label:
                        onTheWay === 0
                          ? name
                          : `${name} (${String(onTheWay)} yolda)`,
                    }))}
                    value={courier}
                    onChange={setChosen}
                  />
                )}
              </Field>
              <WriteButton
                type="button"
                size={UISize.SMALL}
                variant={UIVariant.GHOST}
                onClick={() => setAdding(true)}
              >
                Yeni kurye
              </WriteButton>
            </div>
          </FormGridItem>
          {(load.data?.waiting.length ?? 0) > 0 && (
            <FormGridItem span={12}>
              <Field label="Birlikte götüreceği siparişler">
                {(control) => (
                  <ChipGroup
                    {...control}
                    isMultiple
                    label="Birlikte götüreceği siparişler"
                    options={(load.data?.waiting ?? []).map(
                      ({ contact, no, orderId }) => ({
                        value: orderId,
                        label: `${String(no)}, ${contact}`,
                      })
                    )}
                    value={others}
                    onChange={setOthers}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          {isAdding && (
            <ProgramRecordDialog
              record="employee"
              title="Yeni kurye"
              fields={["name", "phone"]}
              initial={{ duty: "courier" }}
              onClose={() => setAdding(false)}
              onSaved={({ id }) => {
                setAdding(false);
                setChosen(id);
                load.reload();
              }}
            />
          )}
        </>
      )}
    </ActionDialog>
  );
};

/** Teslimat bilgileri: another address, zone, fee or hour. */
const EditDialog = ({
  detail: { delivery, order },
  onClose,
  onDone,
}: {
  readonly detail: DeliveryDetail;
  readonly onDone: () => void;
  readonly onClose: () => void;
}): ReactElement => {
  const write = useWrite();
  const destination = useDestination(delivery.contactId, {
    address: delivery.addressId,
    zone: delivery.zoneId,
    fee: order.lines.find(({ isFee }) => isFee)?.total ?? 0,
    minutes:
      delivery.dueAt === null
        ? null
        : Math.round(
            (Date.parse(delivery.dueAt) - Date.parse(delivery.openedAt)) /
              60_000
          ),
  });
  return (
    <ActionDialog
      title="Teslimat bilgileri"
      description={`Sipariş ${String(order.no)}, ${delivery.contact}`}
      submitLabel="Kaydet"
      reads={destination.reads}
      fields={["address", "zone", "fee", "minutes", "reason"]}
      isDirty={destination.isDirty}
      onClose={onClose}
      onSubmit={async () => {
        await write(
          "delivery.update",
          { order: order.id, ...destination.asked() },
          { done: "Teslimat bilgileri kaydedildi.", onUndone: onDone }
        );
        onDone();
      }}
    >
      {destination.fields}
    </ActionDialog>
  );
};

/** What is done with an order that leaves the place, from its row and from its own page. */
const usePacketActions = (
  onDone: () => void,
  /** After it is with the customer. */
  onArrived = onDone
): PacketActions => {
  const { call } = useEngine();
  const { run } = useRun();
  const write = useWrite();
  const print = usePrintSlips();
  const openDrawer = useDrawer();
  const [open, setOpen] = useState<Dialog | null>(null);
  const [arriving, setArriving] = useState<string | null>(null);
  const close = (): void => setOpen(null);
  const handOver = async ({ isPickup, orderId }: Packet): Promise<void> => {
    const order = await call<OrderView>("orders.get", { order: orderId });
    // What is not paid is asked for first.
    if (order.closedAt === null) {
      setOpen({ kind: "pay", order });
      return;
    }
    const done = await run(
      "delivery.delivered",
      { order: orderId },
      { done: isPickup ? "Teslim alındı." : "Teslim edildi.", onUndone: onDone }
    );
    if (done !== undefined) onArrived();
  };
  const arrive = (packet: Packet): void => {
    setArriving(packet.orderId);
    void handOver(packet).finally(() => setArriving(null));
  };
  const giveOut = (packet: Packet): void => setOpen({ kind: "out", packet });
  const dialogOf = (shown: Dialog): ReactElement => {
    switch (shown.kind) {
      case "out":
        return (
          <OutDialog packet={shown.packet} onDone={onDone} onClose={close} />
        );
      case "pay":
        return (
          <PayDialog
            order={shown.order}
            onPay={(input) => write<OrderAnswer>("delivery.delivered", input)}
            onPaid={({ answer: { order, tickets }, change, opensDrawer }) => {
              void print(tickets);
              // The cash of the door is with the courier, not in the drawer.
              if (opensDrawer && order.kind === "pickup") void openDrawer();
              toast.success(
                [
                  order.kind === "pickup" ? "Teslim alındı." : "Teslim edildi.",
                  ...(change > 0 ? [`Para üstü ${moneyText(change)}.`] : []),
                ].join(" ")
              );
              onArrived();
            }}
            onClose={close}
          />
        );
      case "edit":
        return (
          <EditDialog detail={shown.detail} onDone={onDone} onClose={close} />
        );
      case "message": {
        const { delivery, order } = shown.detail;
        return (
          <Message
            to={{ name: delivery.contact, phone: delivery.phone }}
            asks={[
              {
                kind: "onTheWay",
                values: {
                  siparişNo: String(order.no),
                  tutar: moneyText(order.due),
                },
              },
            ]}
            onClose={close}
          />
        );
      }
    }
  };
  return {
    nextOf: (packet) => {
      const { isPickup, orderId, status } = packet;
      const isBusy = arriving === orderId;
      if (status === "on_the_way")
        return { label: "Teslim edildi", act: () => arrive(packet), isBusy };
      if (status !== "preparing" && status !== "ready" && status !== "returned")
        return null;
      return isPickup
        ? { label: "Müşteri aldı", act: () => arrive(packet), isBusy }
        : { label: "Kuryeye ver", act: () => giveOut(packet), isBusy };
    },
    giveOut,
    giveBack: ({ orderId }) =>
      run(
        "delivery.returned",
        { order: orderId },
        { done: "Sipariş geri döndü.", onUndone: onDone }
      ).then(onDone),
    edit: (detail) => setOpen({ kind: "edit", detail }),
    message: (detail) => setOpen({ kind: "message", detail }),
    dialog: open === null ? null : dialogOf(open),
  };
};

export type { PacketActions };
export { usePacketActions };
