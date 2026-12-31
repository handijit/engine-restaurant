import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import { PatternState } from "@handijitcom/app-kit/react";
import type { SearchHit } from "@handijitcom/app-kit/react";
import {
  ALL_RECORDS,
  KITCHEN_WINDOW,
  SETTING,
} from "@handijitcom/engine-restaurant";
import type { RestaurantProgramDefinition } from "@handijitcom/engine-restaurant";
import { useEffect, useMemo, useState } from "react";
import type { FC, ReactElement, ReactNode } from "react";

import { DevicesProvider } from "./devices";
import { helpOf } from "./help";
import { barOf, createTabRule } from "./bar";
import { createKeyboard, KeyboardContext, MenuKeys, shortcutsOf } from "./keys";
import { MENU, SETTINGS_ITEM } from "./menu";
import { CashPage } from "./pages/CashPage";
import { CampaignPage, CampaignsPage } from "./pages/CampaignPages";
import { CountPage } from "./pages/CountPage";
import { DayEndPage } from "./pages/DayEndPage";
import { DeliveryPage } from "./pages/DeliveryPage";
import { GoodsPage, ReceivePage } from "./pages/GoodsPages";
import {
  PurchaseOrderEditPage,
  PurchaseOrderPage,
} from "./pages/PurchaseOrderPages";
import { KitchenPage } from "./pages/KitchenPage";
import { InvoicePage } from "./pages/InvoicePage";
import { MaterialPage } from "./pages/MaterialPage";
import { MenuPage } from "./pages/MenuPage";
import { OrderPage } from "./pages/OrderPage";
import { SalePage, TablePage } from "./pages/OrderPages";
import { NewPacketPage, PacketPage } from "./pages/PacketPages";
import { PeoplePage, PersonPage } from "./pages/PeoplePages";
import { ProductPage } from "./pages/ProductPage";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { ReservationsPage } from "./pages/ReservationsPage";
import { SettingsScreen } from "./pages/SettingsScreen";
import { StaffPage } from "./pages/StaffPage";
import { StockPage } from "./pages/StockPage";
import { TablesPage } from "./pages/TablesPage";
import { TodayPage } from "./pages/TodayPage";
import type { Route } from "./routes";
import { toursOf } from "./tours";

type RestaurantProgramProps = {
  readonly program: RestaurantProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
};

/**
 * Reads the kind of business the file was set up as before any screen is drawn: the menu and the
 * words are that kind's, and so is the page the program opens on.
 */
const KindGate = ({
  kind,
  onKind,
  children,
}: {
  /** Undefined until it is read; null when the program is of one kind. */
  readonly kind: string | null | undefined;
  readonly onKind: (kind: string | null) => void;
  readonly children: ReactNode;
}): ReactElement => {
  const { call } = useEngine();
  const stored = useLoad(
    () =>
      call<Readonly<Record<string, { readonly value: unknown }>>>(
        "core.settings.get",
        { keys: [SETTING.kind] }
      ),
    []
  );
  const { data } = stored;
  useEffect(() => {
    // Read again after a backup is restored: the place that came may be of another kind.
    if (data !== null)
      onKind((data[SETTING.kind]?.value ?? null) as string | null);
  }, [data, onKind]);
  return (
    <PatternState
      isLoading={kind === undefined}
      error={stored.error}
      onRetry={stored.reload}
    >
      {children}
    </PatternState>
  );
};

/** The page of what the search found (`shell.search`). */
const routeOf = ({ id: found, kind }: SearchHit): Route | null => {
  const id = String(found);
  switch (kind) {
    case "table":
    case "order":
    case "material":
    case "invoice":
      return { view: kind, id };
    case "contact":
      return { view: "person", id };
    case "product":
      return { view: "product", id };
    case "menu":
      return { view: "product", id, isMenu: true };
    default:
      return null;
  }
};

/** What the search finds, each named by its term. */
const FOUND = [
  "table",
  "order",
  "contact",
  "product",
  "menu",
  "material",
  "invoice",
];

/** The screens of the windows beside the program's own. */
const WINDOWS: Readonly<Record<string, Route>> = {
  [KITCHEN_WINDOW.path]: { view: "kitchen" },
};

/** The screens that are one form from top to bottom: saved, the record takes their place. */
const isWriteRoute = ({ view }: Route): boolean =>
  view === "receive" || view === "purchase-order-edit" || view === "day-end";

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const RestaurantProgram: FC<RestaurantProgramProps> = ({ program, bridge }) => {
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  // An import may be taken back from its message while another screen is open: that screen is
  // then drawn again and reads what is left.
  const [imports, setImports] = useState(0);
  // Undefined until the file says which kind it is.
  const [kind, setKind] = useState<string | null | undefined>(undefined);
  const face = useMemo(() => program.forKind(kind ?? null), [kind, program]);
  const items = useMemo(
    () =>
      // Until the kind is read the sidebar is empty: another kind's items would come and go.
      (kind === undefined ? [] : face.menu).map((id) => {
        const item = MENU[id];
        return id === face.start
          ? {
              id,
              ...item,
              matches: ["start" as const, ...(item.matches ?? [])],
            }
          : { id, ...item };
      }),
    [face, kind]
  );
  const tours = useMemo(() => toursOf(face), [face]);
  const help = useMemo(() => helpOf(face), [face]);
  const [keyboard] = useState(createKeyboard);
  const shortcuts = useMemo(
    () => shortcutsOf(face.menu, keyboard, face.term),
    [face, keyboard]
  );
  const bar = useMemo(() => barOf(face.menu, face.term), [face]);
  const [{ opensOn, tabs }] = useState(() => createTabRule(face.start));
  useEffect(() => opensOn(face.start), [face, opensOn]);
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  const screenOf = (route: Route): ReactNode => {
    switch (route.view) {
      case "start":
        return screenOf(MENU[face.start].route);
      case "today":
        return <TodayPage key={imports} />;
      case "tables":
        return (
          <TablesPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "table":
        return (
          <TablePage key={`${route.id}:${String(imports)}`} id={route.id} />
        );
      case "sale":
        return (
          <SalePage
            key={`${route.order ?? ""}:${String(imports)}`}
            {...(route.order === undefined ? {} : { order: route.order })}
          />
        );
      case "kitchen":
        return (
          <KitchenPage
            {...(route.station === undefined ? {} : { station: route.station })}
          />
        );
      case "delivery":
        return (
          <DeliveryPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "delivery-new":
        return <NewPacketPage key={imports} contact={route.contact} />;
      case "packet":
        return <PacketPage key={route.id} id={route.id} />;
      case "reservations":
        return (
          <ReservationsPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
            {...(route.day === undefined ? {} : { day: route.day })}
          />
        );
      case "menu":
        return (
          <MenuPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "product":
        return (
          <ProductPage
            key={route.id}
            id={route.id}
            isMenu={route.isMenu === true}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "stock":
        return (
          <StockPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "material":
        return <MaterialPage key={route.id} id={route.id} />;
      case "receive":
        return (
          <ReceivePage
            key={route.order}
            {...(route.order === undefined ? {} : { order: route.order })}
          />
        );
      case "purchase-order":
        return <PurchaseOrderPage key={route.id} id={route.id} />;
      case "purchase-order-edit":
        return (
          <PurchaseOrderEditPage
            key={route.id}
            {...(route.id === undefined ? {} : { id: route.id })}
          />
        );
      case "goods":
        return <GoodsPage key={route.id} id={route.id} />;
      case "count":
        return <CountPage key={route.id} id={route.id} />;
      case "campaigns":
        return (
          <CampaignsPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "campaign":
        return <CampaignPage key={route.id} id={route.id} />;
      case "cash":
        return (
          <CashPage
            key={imports}
            status={route.status}
            days={route.days}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "people":
        return (
          <PeoplePage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "person":
        return (
          <PersonPage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "day-end":
        return <DayEndPage />;
      case "order":
        return <OrderPage key={route.id} id={route.id} />;
      case "invoice":
        return <InvoicePage key={route.id} id={route.id} />;
      case "staff":
        return (
          <StaffPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "reports":
        return <ReportsScreen />;
      case "report":
        return <ReportDetailScreen key={route.id} id={route.id} />;
      case "import":
        return <ImportPage onDone={() => setImports((count) => count + 1)} />;
      case "settings":
        // Not keyed by the section: a screen drawn anew would lose its unsaved fields.
        return (
          <SettingsScreen
            bridge={bridge}
            {...(route.section === undefined ? {} : { section: route.section })}
          />
        );
    }
  };
  return (
    <ProgramFrame<Route>
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "start" }}
      windows={WINDOWS}
      items={items}
      settings={SETTINGS_ITEM}
      shortcuts={shortcuts}
      bar={bar}
      tabs={tabs}
      isWriteRoute={isWriteRoute}
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          placeholder={`Müşteri, ürün ya da ${face.term("order").toLocaleLowerCase("tr-TR")} no ara`}
          kindLabels={Object.fromEntries(
            FOUND.map((kind) => [kind, face.term(kind)])
          )}
        />
      }
      help={help}
      tours={tours}
      helpScreenOf={helpScreenOf}
      firstRun={(done) => (
        <FirstStart
          name={program.name}
          glyph={glyph}
          objects="menü, siparişler ve müşteriler"
          done={done}
          {...(program.kinds.length === 0
            ? {}
            : {
                setup: {
                  label: "İşletme türü",
                  options: program.kinds.map(
                    ({ description, label, value }) => ({
                      value,
                      label,
                      ...(description === undefined ? {} : { description }),
                    })
                  ),
                  save: ([chosen], call) =>
                    call("core.preset.apply", { kind: chosen }),
                },
              })}
        />
      )}
    >
      {(route) => (
        <EngineProvider
          profile={face}
          terms={face.lookup}
          records={ALL_RECORDS}
        >
          <DevicesProvider bridge={bridge}>
            <KeyboardContext value={keyboard}>
              <MenuKeys />
              <KindGate kind={kind} onKind={setKind}>
                {screenOf(route)}
              </KindGate>
            </KeyboardContext>
          </DevicesProvider>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { RestaurantProgramProps };
export { RestaurantProgram };
