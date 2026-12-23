import { formatDay } from "@handijitcom/app-kit";
import {
  loadTiles,
  useEngine,
  useLoad,
  useSeen,
} from "@handijitcom/app-kit/program-react";
import {
  HomePage,
  StartChecklist,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { HomeListItem } from "@handijitcom/app-kit/react";
import { formatPhone } from "@handijitcom/ui";
import { today } from "@handijitcom/date";
import { COMPANY_CHANNELS } from "@handijitcom/engine-kit";
import { labelOfReservation, SETTING } from "@handijitcom/engine-restaurant";
import type {
  BoardCard,
  DeliveryView,
  ReservationView,
  StockState,
  TodayView,
  UnprintedSlip,
} from "@handijitcom/engine-restaurant";
import type { FC } from "react";

import { minutesText, moneyText, timeText } from "../kit";
import type { Page } from "../kit";
import { readAll } from "../more";
import type { Route } from "../routes";

type Debtor = {
  readonly id: string;
  readonly name: string;
  readonly balance: number;
  readonly overdueDays: number;
};

/** How many of each kind stand in the waiting list. */
const WAITING = 5;

/** Bugün (TASARIM section 3): how the day goes, what waits for somebody and the main action. */
const TodayPage: FC = () => {
  const { call, has, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const seen = useSeen("checklist");
  const load = useLoad(() => {
    const some = (channel: string, input: object = {}) =>
      call<Page<unknown>>(channel, { limit: 1, ...input });
    /** Read only by a kind of business that has it. */
    const of = <T,>(module: string, read: () => Promise<T>) =>
      has(module) ? read() : Promise.resolve(null);
    return loadTiles({
      day: () => call<TodayView>("dashboard.today"),
      kitchen: () =>
        call<readonly BoardCard[]>("kitchen.board", { station: null }),
      unprinted: () => call<readonly UnprintedSlip[]>("kitchen.unprinted"),
      packets: () =>
        of("delivery", async () => {
          const [ready, away] = await Promise.all(
            ["preparing", "on_the_way"].map((tab) =>
              readAll<DeliveryView>(call, "delivery.list", { tab })
            )
          );
          return [...(away ?? []), ...(ready ?? [])];
        }),
      guests: () =>
        of("reservations", async () => {
          const [calls, guests] = await Promise.all(
            [{ toCall: true }, { from: today(), to: today() }].map((asked) =>
              readAll<ReservationView>(call, "reservations.list", asked)
            )
          );
          return {
            calls: calls ?? [],
            waited: (guests ?? []).filter(
              ({ status }) => status === "booked" || status === "confirmed"
            ),
          };
        }),
      materials: () =>
        call<Readonly<Record<StockState, number>>>("inventory.states"),
      debtors: () =>
        call<Page<Debtor>>("party.debtors", { overdue: true, limit: WAITING }),
      company: () =>
        call<{ address: string | null; phone: string | null }>(
          COMPANY_CHANNELS.get
        ),
      vat: () =>
        call<Readonly<Record<string, { readonly value: boolean }>>>(
          "core.settings.get",
          { keys: [SETTING.vatChecked] }
        ),
      products: () => some("catalog.product:list"),
      tables: () => of("floor", () => some("floor.table:list")),
      staff: () => some("staff.employee:list"),
      orders: () => some("orders.list"),
    });
  }, []);
  const { data } = load;
  const day = data?.day ?? null;
  const order = lower("order");
  const to = (route: Route) => (): void => navigation.navigate(route);

  const late = (data?.kitchen ?? []).filter(
    ({ minutes, targetMin }) => targetMin !== null && minutes > targetMin
  );
  const waited = data?.guests?.waited ?? [];
  const guests = [
    ...(data?.guests?.calls ?? []).toReversed(),
    ...waited.filter(({ isToCall }) => !isToCall),
  ];
  const materials = data?.materials ?? null;
  const short =
    materials === null
      ? 0
      : materials.critical + materials.out + materials.expired;
  const unprinted = data?.unprinted?.length ?? 0;
  const nextUp: HomeListItem[] = [
    ...(day?.isOverdue === true
      ? [
          {
            id: "day-end",
            title: "Gün sonu yapılmadı",
            meta: `${formatDay(day.date)} günü hâlâ açık; satışlar o güne yazılıyor`,
            status: { label: "Gecikti", tone: "danger" as const },
            onOpen: to({ view: "day-end" }),
          },
        ]
      : []),
    // The rates stay a suggestion, sales or not, until the place says they are its own.
    ...(data?.vat?.[SETTING.vatChecked]?.value === false
      ? [
          {
            id: "vat",
            title: "KDV oranlarını kontrol edin",
            meta: "Yeni ürünlere önerilen oran yazılıyor; işletmenize uyduğunu onaylayın",
            status: { label: "Onaylanmadı", tone: "warning" as const },
            onOpen: to({ view: "menu", tab: "rules" }),
          },
        ]
      : []),
    ...(unprinted === 0
      ? []
      : [
          {
            id: "unprinted",
            title: "Basılmayan mutfak fişi var",
            meta: `${String(unprinted)} fiş; mutfak ekranından yeniden basın`,
            status: { label: "Yazıcı", tone: "danger" as const },
            onOpen: to({ view: "kitchen" }),
          },
        ]),
    ...late.slice(0, WAITING).map((card): HomeListItem => ({
      id: `${card.orderId}-${card.stationId}`,
      title: card.name,
      meta: `${card.station} · ${minutesText(card.minutes)} önce gönderildi`,
      status: { label: "Gecikti", tone: "danger" },
      onOpen: to({ view: "kitchen", station: card.stationId }),
    })),
    ...(data?.packets ?? [])
      .filter(({ isLate }) => isLate)
      .slice(0, WAITING)
      .map((packet): HomeListItem => ({
        id: packet.id,
        title: packet.contact,
        meta: [
          `Paket ${String(packet.no)}`,
          `söz verilen ${timeText(packet.dueAt as string)}`,
          packet.courier,
        ]
          .filter(Boolean)
          .join(" · "),
        status: { label: "Gecikti", tone: "danger" },
        onOpen: to({ view: "packet", id: packet.orderId }),
      })),
    ...guests.slice(0, WAITING).map((guest): HomeListItem => ({
      id: guest.id,
      title: guest.contact,
      meta: [
        guest.startsAt.startsWith(today())
          ? guest.startsAt.slice(-5)
          : `${formatDay(guest.startsAt.slice(0, 10))} ${guest.startsAt.slice(-5)}`,
        `${String(guest.guests)} kişi`,
        guest.isToCall && guest.phone !== null && formatPhone(guest.phone),
        guest.tables.map(({ name }) => name).join(" + "),
      ]
        .filter(Boolean)
        .join(" · "),
      status: {
        label: guest.isToCall ? "Aranacak" : labelOfReservation(guest.status),
        tone: guest.status === "confirmed" ? "info" : "warning",
      },
      onOpen: to({ view: "reservations" }),
    })),
    ...(data?.debtors?.rows ?? []).map((debtor): HomeListItem => ({
      id: debtor.id,
      title: debtor.name,
      meta: `${moneyText(debtor.balance)} borç · ${String(debtor.overdueDays)} gün gecikti`,
      status: { label: "Vadesi geçti", tone: "danger" },
      onOpen: to({ view: "person", id: debtor.id, tab: "account" }),
    })),
  ];

  const hasTables = has("floor");
  const checklist = [
    {
      id: "company",
      label: "Firma bilgilerinizi girin",
      hint: "Hesap dökümünde ve faturada adınız, adresiniz yazar.",
      isDone: data?.company?.address != null || data?.company?.phone != null,
      onSelect: to({ view: "settings", section: "company" }),
    },
    {
      id: "products",
      label: "Yemek ve içeceklerinizi yazın",
      hint: "Menü bölümünde; hazır listeniz varsa Excel’den alınır.",
      isDone: (data?.products?.total ?? 0) > 0,
      onSelect: to({ view: "menu" }),
    },
    ...(hasTables
      ? [
          {
            id: "tables",
            label: "Salonunuzu ve masalarınızı ekleyin",
            hint: "Masalar bölümünün Salon düzeni sekmesinde.",
            isDone: (data?.tables?.total ?? 0) > 0,
            onSelect: to({ view: "tables", tab: "layout" }),
          },
        ]
      : []),
    {
      id: "staff",
      label: "Çalışanlarınızı ekleyin",
      hint: `Garson ${order} açarken, kurye paket çıkarken seçilir.`,
      isDone: (data?.staff?.total ?? 0) > 0,
      onSelect: to({ view: "staff" }),
    },
    {
      id: "order",
      label: `İlk ${term("order.acc")} açın`,
      hint: hasTables ? "Masaya tıklayın ya da Satış’ı açın." : "Satış’ı açın.",
      isDone: (data?.orders?.total ?? 0) > 0,
      onSelect: to({ view: hasTables ? "tables" : "sale" }),
    },
  ];
  const isStarting =
    data !== null &&
    seen.isSeen === false &&
    checklist.some(({ isDone }) => !isDone);

  return (
    <HomePage
      {...(day === null
        ? {}
        : {
            subtitle: `${formatDay(day.date)} · ${
              day.openedAt === null
                ? "henüz satış yok"
                : `${moneyText(day.sales)} satış, ${String(day.orders)} ${order}`
            }`,
          })}
      primaryAction={{
        label: "Hızlı satış",
        onClick: to({ view: "sale" }),
      }}
      tiles={[
        {
          id: "open",
          label:
            day === null || day.open.amount === 0
              ? `Açık ${order}`
              : `Açık ${order}, ${moneyText(day.open.amount)}`,
          count: day?.open.count ?? 0,
          tone: "info",
          onOpen: to(hasTables ? { view: "tables" } : { view: "sale" }),
        },
        ...(has("delivery")
          ? [
              {
                id: "packets",
                label: "Teslim edilecek paket",
                count: day?.packets ?? 0,
                tone: "warning" as const,
                onOpen: to({ view: "delivery" }),
              },
            ]
          : []),
        has("reservations")
          ? {
              id: "guests",
              label: "Beklenen rezervasyon",
              count: waited.length,
              tone: "neutral",
              onOpen: to({ view: "reservations" }),
            }
          : {
              id: "debtors",
              label: "Vadesi geçen borçlu",
              count: data?.debtors?.total ?? 0,
              tone: "danger",
              onOpen: to({ view: "people", tab: "debtors" }),
            },
        {
          id: "materials",
          label: "Azalan malzeme",
          count: short,
          tone: "danger",
          onOpen: to({ view: "stock", tab: "buy" }),
        },
      ]}
      nextUp={nextUp}
      nextUpTitle="Bekleyenler"
      emptyNextUp={{
        text: "Bekleyen iş yok.",
        tip: "Geciken siparişler, bugünkü rezervasyonlar ve ödeme günü geçen borçlar burada görünür.",
      }}
      {...(isStarting
        ? {
            checklist: (
              <StartChecklist
                items={checklist}
                onDismiss={() => void seen.markSeen()}
              />
            ),
          }
        : {})}
      isLoading={load.isLoading && data === null}
      error={load.error}
      onRetry={load.reload}
      testId="today"
    />
  );
};

export { TodayPage };
