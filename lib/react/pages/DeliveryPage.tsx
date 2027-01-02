import {
  useEngine,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  RulesPanel,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { OUT_OF_ZONE_RULES, SETTING } from "@handijitcom/engine-restaurant";
import type {
  DeliveryView,
  OutOfZoneRule,
} from "@handijitcom/engine-restaurant";
import {
  ChipGroup,
  DataTable,
  Field,
  formatPhone,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";

import { usePacketActions } from "../delivery/actions";
import { Couriers } from "../delivery/couriers";
import { PacketStatus } from "../delivery/packet-bar";
import { moneyText, timeText } from "../kit";
import { SmallList } from "../parts/small-list";
import type { DeliveryTab, Route } from "../routes";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";
import { useRepeat } from "../use-repeat";
import { readOnly } from "../parts/cells";

/** How often the orders are read again: the kitchen marks them ready meanwhile. */
const EVERY_SECONDS = 20;

const LISTS = [
  { id: "all", label: "Tümü", empty: "Henüz paket sipariş yok." },
  { id: "new", label: "Yeni", empty: "Gönderilmeyi bekleyen paket yok." },
  { id: "preparing", label: "Hazırlanıyor", empty: "Hazırlanan paket yok." },
  { id: "on_the_way", label: "Yolda", empty: "Yolda paket yok." },
  {
    id: "delivered",
    label: "Teslim edildi",
    empty: "Bugün teslim edilen paket yok.",
  },
] as const;

const Zones = (): ReactElement => (
  <SmallList<{
    readonly id: string;
    readonly version: number;
    readonly name: string;
    readonly min_order: number;
    readonly fee: number;
    readonly eta_min: number | null;
    readonly neighborhoods: readonly {
      readonly name: string;
      readonly district: string | null;
    }[];
  }>
    record="zone"
    channel="delivery.zone"
    nameOf={({ name }) => name}
    label="Teslimat bölgeleri"
    addLabel="Yeni bölge"
    emptyMessage="Henüz bölge yok; her adrese ücretsiz gidilir. “Yeni bölge” deyip bölgenin adını ve gittiğiniz mahalleleri yazın; en az tutar, ücret ve süre o mahallelere uygulanır."
    fields={["name", "min_order", "fee", "eta_min", "neighborhoods"]}
    columns={[
      {
        key: "name",
        isWrapped: true,
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "neighborhoods",
        isWrapped: true,
        label: "Mahalleler",
        render: ({ neighborhoods }) =>
          neighborhoods
            .map(({ district, name }) =>
              district === null ? name : `${name} (${district})`
            )
            .join(", "),
      },
      {
        key: "min_order",
        label: "En az tutar",
        isMoney: true,
        render: ({ min_order }) =>
          min_order === 0 ? "–" : moneyText(min_order),
      },
      {
        key: "fee",
        label: "Teslimat ücreti",
        isMoney: true,
        render: ({ fee }) => (fee === 0 ? "Ücretsiz" : moneyText(fee)),
      },
      {
        key: "eta_min",
        label: "Süre",
        render: ({ eta_min }) =>
          eta_min === null ? "–" : `${String(eta_min)} dk`,
      },
    ]}
  />
);

const Rules = (): ReactElement => {
  const { form, isDirty, isSaving, save, setForm } =
    useSettingsForm<OutOfZoneRule>({
      keys: [SETTING.outOfZone],
      read: (values) => values[SETTING.outOfZone] as OutOfZoneRule,
      write: (rule) => ({ [SETTING.outOfZone]: rule }),
    });
  return (
    <RulesPanel
      sections={[
        {
          id: "zone",
          label: "Bölge dışındaki adres",
          isDirty,
          isSaving,
          onSave: save,
          content: (
            <Field
              label="Adres hiçbir teslimat bölgesinde değilse"
              hint="Teslimat bölgesi yazılmadıysa her adrese gidilir."
            >
              {(control) => (
                <ChipGroup
                  {...control}
                  label="Adres hiçbir teslimat bölgesinde değilse"
                  options={[...OUT_OF_ZONE_RULES]}
                  value={form}
                  onChange={(rule) => {
                    if (rule !== null) setForm(rule);
                  }}
                />
              )}
            </Field>
          ),
        },
      ]}
    />
  );
};

const Packets = ({
  frame,
  onDone,
  tab,
}: {
  readonly frame: Frame;
  readonly tab: (typeof LISTS)[number];
  /** After something is done with one: the counts are read again. */
  readonly onDone: () => void;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const list = useListed<DeliveryView>("delivery.list", {
    input: { tab: tab.id },
    placeholder: "Müşteri, telefon ya da sipariş no ara",
  });
  const refresh = (): void => {
    list.reload();
    onDone();
  };
  useRepeat(EVERY_SECONDS, refresh);
  const actions = usePacketActions(refresh);
  const add = {
    label: "Yeni paket sipariş",
    isWrite: true,
    onClick: () =>
      navigation.navigate({ view: "delivery-new", round: Date.now() }),
  };
  return (
    <>
      <ListPage
        {...frame}
        {...list.page}
        primaryAction={add}
        empty={{
          title: tab.empty,
          ...(tab.id === "new" || tab.id === "all" ? { action: add } : {}),
        }}
      >
        <DataTable<DeliveryView>
          label="Paket siparişler"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={({ orderId }) =>
            navigation.navigate({ view: "packet", id: orderId })
          }
          columns={readOnly("page", [
            {
              key: "no",
              label: "No",
              isNumeric: true,
              isAlwaysVisible: true,
              render: ({ no }) => String(no),
            },
            {
              key: "contact",
              isWrapped: true,
              label: "Müşteri",
              isAlwaysVisible: true,
              render: ({ contact }) => contact,
            },
            {
              key: "work",
              isWrapped: true,
              label: "Ne istendi",
              render: ({ work }) => (work === "" ? "–" : work),
            },
            {
              key: "address",
              isWrapped: true,
              label: "Adres",
              render: ({ address, isPickup }) =>
                isPickup ? "Gel al" : address,
            },
            {
              key: "status",
              label: "Durum",
              isAlwaysVisible: true,
              render: ({ isLate, status }) => (
                <PacketStatus status={status} isLate={isLate} />
              ),
            },
            {
              key: "courier",
              isWrapped: true,
              label: "Kurye",
              render: ({ courier }) => courier ?? "–",
            },
            {
              key: "total",
              label: "Tutar",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ total }) => (total === 0 ? "–" : moneyText(total)),
            },
            {
              key: "due",
              label: "Alınacak",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ due, status }) =>
                status === "cancelled" || due <= 0 ? "–" : moneyText(due),
            },
            {
              key: "at",
              label: "Saat",
              render: ({ openedAt }) => timeText(openedAt),
            },
            {
              key: "due-at",
              label: "Söz verilen",
              render: ({ dueAt }) => (dueAt === null ? "–" : timeText(dueAt)),
            },
            {
              key: "phone",
              label: "Telefon",
              render: ({ phone }) =>
                phone === null ? "–" : formatPhone(phone),
            },
            {
              key: "zone",
              label: "Bölge",
              render: ({ zone }) => zone ?? "–",
            },
            {
              key: "note",
              isWrapped: true,
              label: "Not",
              render: ({ note }) => (note === "" ? "–" : note),
            },
            {
              key: "next",
              srLabel: "İşlem",
              align: "end",
              isAlwaysVisible: true,
              render: (packet) => {
                const next = packet.hasUnsent ? null : actions.nextOf(packet);
                return next === null ? null : (
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.SECONDARY}
                    isLoading={next.isBusy}
                    aria-label={`${next.label}: ${packet.contact}`}
                    onClick={(event) => {
                      // The row under it opens on a click.
                      event.stopPropagation();
                      next.act();
                    }}
                  >
                    {next.label}
                  </WriteButton>
                );
              },
            },
          ])}
        />
      </ListPage>
      {actions.dialog}
    </>
  );
};

/** Paket servis: the orders that leave the place by where they stand, the couriers and the zones. */
const DeliveryPage: FC<{ readonly tab?: DeliveryTab }> = ({ tab = "all" }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const counts = useLoad(
    () => call<Readonly<Record<string, number>>>("delivery.counts"),
    [tab]
  );
  const frame: Frame = {
    title: "Paket servis",
    testId: "delivery",
    tabs: {
      activeId: tab,
      onChange: (id) =>
        navigation.replace({ view: "delivery", tab: id as DeliveryTab }),
      items: [
        ...LISTS.map(({ id, label }) => ({
          id,
          label,
          ...(id === "all" ? {} : { count: counts.data?.[id] ?? null }),
        })),
        { id: "couriers", label: "Kuryedeki para" },
        { id: "zones", label: "Teslimat bölgeleri" },
        { id: "rules", label: "Kurallar" },
      ],
    },
  };
  switch (tab) {
    case "couriers":
      return <ListPage {...frame} panel={<Couriers />} />;
    case "zones":
      return <ListPage {...frame} panel={<Zones />} />;
    case "rules":
      return <ListPage {...frame} panel={<Rules />} />;
    default:
      return (
        <Packets
          key={tab}
          frame={frame}
          tab={LISTS.find(({ id }) => id === tab) ?? LISTS[0]}
          onDone={counts.reload}
        />
      );
  }
};

export { DeliveryPage };
