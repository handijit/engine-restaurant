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
import { PatternState, useNavigation } from "@handijitcom/app-kit/react";
import { ALL_RECORDS, SETTING } from "@handijitcom/engine-restaurant";
import type { RestaurantProgramDefinition } from "@handijitcom/engine-restaurant";
import { useEffect, useMemo, useState } from "react";
import type { FC, ReactElement, ReactNode } from "react";

import { HELP } from "./help";
import { MENU, SETTINGS_ITEM } from "./menu";
import { CashPage } from "./pages/CashPage";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { SettingsScreen } from "./pages/SettingsScreen";
import { StaffPage } from "./pages/StaffPage";
import { TodayPage } from "./pages/TodayPage";
import type { Route } from "./routes";
import { TOURS } from "./tours";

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
  program,
  kind,
  onKind,
  children,
}: {
  readonly program: RestaurantProgramDefinition;
  /** Undefined until it is read; null when the program is of one kind. */
  readonly kind: string | null | undefined;
  readonly onKind: (kind: string | null) => void;
  readonly children: ReactNode;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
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
    if (data === null || kind !== undefined) return;
    const chosen = (data[SETTING.kind]?.value ?? null) as string | null;
    onKind(chosen);
    const { start } = program.forKind(chosen);
    if (start !== "today") navigation.replace(MENU[start].route);
  }, [data, kind, navigation, onKind, program]);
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
    () => face.menu.map((id) => ({ id, ...MENU[id] })),
    [face]
  );
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  const screenOf = (route: Route): ReactNode => {
    switch (route.view) {
      case "today":
        return <TodayPage key={imports} />;
      case "cash":
        return (
          <CashPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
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
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      search={<ProgramSearch<Route> routeOf={() => null} />}
      help={HELP}
      tours={TOURS}
      helpScreenOf={helpScreenOf}
      firstRun={(done) => (
        <FirstStart
          name={program.name}
          glyph={glyph}
          objects="menü, masalar ve adisyonlar"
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
          <KindGate program={program} kind={kind} onKind={setKind}>
            {screenOf(route)}
          </KindGate>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { RestaurantProgramProps };
export { RestaurantProgram };
