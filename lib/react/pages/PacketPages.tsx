import { formatDay } from "@handijitcom/app-kit";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  LeaveQuestion,
  Page,
  PatternState,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { ONE } from "@handijitcom/engine-restaurant";
import type {
  LastOrder,
  OrderView,
  SalesGrid,
} from "@handijitcom/engine-restaurant";
import {
  Alert,
  Button,
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  formatNumber,
  Input,
  SegmentedControl,
  Text,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useEffect, useState } from "react";

import { useDestination } from "../delivery/destination";
import { PacketBar } from "../delivery/packet-bar";
import { useAddressSlip } from "../delivery/slip";
import { moneyText } from "../kit";
import { useOrder } from "../order/use-order";
import type { OrderWork } from "../order/use-order";
import { PersonField } from "../parts/picker";
import type { Route } from "../routes";
import { Register } from "./OrderPages";

/** What of an order its delivery is read again for. */
const seenOf = ({ due, hasDrafts, lines, total }: OrderView): string =>
  [due, total, hasDrafts, ...lines.map(({ status }) => status)].join(":");

/** An order that leaves the place: its delivery over the products, the order beside them. */
const PacketRegister = ({
  grid,
  opening,
  work,
}: {
  readonly grid: SalesGrid;
  readonly work: OrderWork;
  readonly opening?: ReactElement;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const { order, reload } = work;
  // Nothing is left to do on it: its tab goes with it.
  const back = (): void => navigation.replace({ view: "delivery" });
  return (
    <Register
      grid={grid}
      work={work}
      onClosed={back}
      {...(opening === undefined ? {} : { opening })}
    >
      {order !== null && (
        <PacketBar
          order={order.id}
          seen={seenOf(order)}
          onArrived={back}
          onChanged={() => void reload().catch(() => undefined)}
        />
      )}
    </Register>
  );
};

/** What the customer on the phone ordered last, added at one press. */
const LastOrderNote = ({
  contact,
  onRepeat,
}: {
  readonly contact: string;
  readonly onRepeat: () => Promise<void>;
}): ReactElement | null => {
  const { call } = useEngine();
  const { data: last, isLoading } = useLoad(
    () => call<LastOrder | null>("orders.last", { contact }),
    [contact]
  );
  // Never another customer's.
  return isLoading || last === null ? null : (
    <FormGridItem span={12}>
      <Alert
        tone="info"
        variant="inline"
        action={
          <WriteButton
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.SECONDARY}
            onClick={onRepeat}
          >
            Aynısını ekle
          </WriteButton>
        }
      >
        {`Son siparişi (${formatDay(last.date)}): ${last.dishes.join(", ")}`}
      </Alert>
    </FormGridItem>
  );
};

const PHONE = "Telefon";
const FIRST = {
  isPickup: false,
  contactId: null as string | null,
  channel: PHONE,
  externalRef: "",
  note: "",
};

const NewRegister = ({
  channels,
  contact = null,
  grid,
}: {
  /** The customer it was begun from. */
  readonly contact?: string | null | undefined;
  readonly grid: SalesGrid;
  /** Where orders came from before. */
  readonly channels: readonly string[];
}): ReactElement => {
  const [first] = useState({ ...FIRST, contactId: contact });
  const [form, setForm] = useState(first);
  const { channel, contactId, externalRef, isPickup, note } = form;
  const change = (values: Partial<typeof FIRST>): void =>
    setForm({ ...form, ...values });
  const destination = useDestination(contactId);
  const work = useOrder(null, {
    kind: isPickup ? "pickup" : "delivery",
    contactId,
    channel: channel.trim(),
    externalRef: channel.trim() === PHONE ? "" : externalRef.trim(),
    note: note.trim(),
    delivery: isPickup ? {} : destination.asked(),
  });
  return (
    <PacketRegister
      grid={grid}
      work={work}
      opening={
        <div className="restaurant-destination">
          {/* Until the first dish opens the order, what is typed is nowhere else. */}
          <LeaveQuestion isDirty={work.order === null && form !== first} />
          <Text>Bilgileri yazın, sonra soldan ürünleri seçin.</Text>
          <FormGrid>
            <FormGridItem span={12}>
              <SegmentedControl
                label="Nasıl teslim edilecek"
                options={[
                  { value: "delivery", label: "Adrese" },
                  { value: "pickup", label: "Gel al" },
                ]}
                value={isPickup ? "pickup" : "delivery"}
                onChange={(value) => change({ isPickup: value === "pickup" })}
              />
            </FormGridItem>
            <FormGridItem span={12}>
              <PersonField
                isRequired
                value={contactId}
                onChange={(id) => change({ contactId: id })}
              />
            </FormGridItem>
            {!isPickup && destination.fields()}
            {contactId !== null && (
              <LastOrderNote contact={contactId} onRepeat={work.repeat} />
            )}
            <FormGridItem span={12}>
              <Field label="Sipariş nereden geldi">
                {(control) => (
                  <Input
                    {...control}
                    value={channel}
                    maxLength={40}
                    onChange={(event) =>
                      change({ channel: event.target.value })
                    }
                  />
                )}
              </Field>
            </FormGridItem>
            {channels.length > 0 && (
              <FormGridItem span={12}>
                <ChipGroup
                  label="Daha önce gelen yerler"
                  options={[...new Set([PHONE, ...channels])].map((name) => ({
                    value: name,
                    label: name,
                  }))}
                  value={channel}
                  onChange={(name) => change({ channel: name ?? "" })}
                />
              </FormGridItem>
            )}
            {channel.trim() !== PHONE && channel.trim() !== "" && (
              <FormGridItem span={12}>
                <Field
                  label="Oradaki sipariş no"
                  hint="Aynı numara ikinci kez girilmez."
                >
                  {(control) => (
                    <Input
                      {...control}
                      value={externalRef}
                      maxLength={60}
                      onChange={(event) =>
                        change({ externalRef: event.target.value })
                      }
                    />
                  )}
                </Field>
              </FormGridItem>
            )}
            <FormGridItem span={12}>
              <Field label="Not" hint="Mutfak ve adres fişinde yazar.">
                {(control) => (
                  <Input
                    {...control}
                    value={note}
                    maxLength={200}
                    onChange={(event) => change({ note: event.target.value })}
                  />
                )}
              </Field>
            </FormGridItem>
          </FormGrid>
        </div>
      }
    />
  );
};

/** Yeni paket sipariş: whom and where beside the products; the first dish opens the order. */
const NewPacketPage: FC<{ readonly contact?: string | undefined }> = ({
  contact,
}) => {
  const { call } = useEngine();
  const load = useLoad(async () => {
    const [grid, channels] = await Promise.all([
      call<SalesGrid>("catalog.sales-grid"),
      call<readonly string[]>("delivery.channels"),
    ]);
    return { grid, channels };
  }, []);
  return (
    <Page title="Yeni paket sipariş" layout="fill" testId="delivery-new">
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
      >
        {load.data !== null && <NewRegister contact={contact} {...load.data} />}
      </PatternState>
    </Page>
  );
};

const OpenRegister = ({
  first,
  grid,
}: {
  readonly first: OrderView;
  readonly grid: SalesGrid;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const work = useOrder(first, { kind: first.kind });
  const isGone = work.order === null;
  // Cancelled, or paid at the door: there is nothing left to take here.
  useEffect(() => {
    if (isGone) navigation.replace({ view: "delivery" });
  }, [isGone, navigation]);
  return <PacketRegister grid={grid} work={work} />;
};

/** One that is paid: nothing is added to it, it is only brought. */
const PaidPacket = ({
  onChanged,
  order,
}: {
  readonly order: OrderView;
  readonly onChanged: () => void;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const printSlip = useAddressSlip();
  return (
    <ContentCard
      title={order.name}
      actions={
        <Button
          type="button"
          variant={UIVariant.SECONDARY}
          onClick={() => navigation.navigate({ view: "order", id: order.id })}
        >
          Ödeme, iade ve fatura
        </Button>
      }
    >
      <PacketBar
        order={order.id}
        seen={seenOf(order)}
        onArrived={() => navigation.replace({ view: "delivery" })}
        onSlip={() => printSlip(order.id)}
        onChanged={onChanged}
      />
      <ul className="restaurant-shares">
        {order.lines
          .filter(({ qty }) => qty > 0)
          .map(({ id, name, portion, qty, total }) => (
            <li key={id}>
              <span>
                {`${formatNumber(qty / ONE, 2)} x ${[name, portion].filter(Boolean).join(" · ")}`}
              </span>
              <span>{moneyText(total)}</span>
            </li>
          ))}
      </ul>
    </ContentCard>
  );
};

/** An order that leaves the place, on its own. */
const PacketPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call } = useEngine();
  const load = useLoad(async () => {
    const [order, grid] = await Promise.all([
      call<OrderView>("orders.get", { order: id }),
      call<SalesGrid>("catalog.sales-grid"),
    ]);
    return { order, grid };
  }, [id]);
  const order = load.data?.order;
  return (
    <Page
      title={order === undefined ? "Paket sipariş" : order.name}
      layout={order?.closedAt === null ? "fill" : "scroll"}
      testId="packet"
    >
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
      >
        {load.data === null ? null : load.data.order.closedAt === null ? (
          <OpenRegister first={load.data.order} grid={load.data.grid} />
        ) : (
          <PaidPacket order={load.data.order} onChanged={load.reload} />
        )}
      </PatternState>
    </Page>
  );
};

export { NewPacketPage, PacketPage };
