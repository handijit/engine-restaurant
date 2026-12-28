import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { PatternState, useNavigation } from "@handijitcom/app-kit/react";
import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import type { CashClosePort } from "@handijitcom/domain-treasury/react";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import type {
  BusinessDayState,
  DayBlocker,
} from "@handijitcom/engine-restaurant";
import { Button, EmptyState, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef } from "react";

import { usePrintPaper } from "../devices";
import type { Route } from "../routes";

/** The day as `treasury.session.read` answers it: a blocker names what opens it. */
type ReadDay = Omit<Awaited<ReturnType<CashClosePort["read"]>>, "blockers"> & {
  readonly blockers: readonly DayBlocker[];
};

const WAYS: Readonly<
  Record<
    DayBlocker["action"],
    { readonly label: string; readonly route: Route }
  >
> = {
  orders: { label: "Göster", route: { view: "cash", tab: "orders" } },
  deliveries: { label: "Paket servis", route: { view: "delivery" } },
  couriers: {
    label: "Kuryedeki para",
    route: { view: "delivery", tab: "couriers" },
  },
};

/** The till counted once, the difference explained, the day closed. */
const DayEndWizard = (): ReactElement => {
  const { call } = useEngine();
  const printPaper = usePrintPaper();
  const navigation = useNavigation<Route>();
  const closed = useRef("");
  return (
    <CashCloseWizard
      port={{
        read: async () => {
          const day = await call<ReadDay>("treasury.session.read");
          return {
            ...day,
            blockers: day.blockers.map(({ action, text }) => ({
              text,
              action: {
                label: WAYS[action].label,
                onClick: () => navigation.navigate(WAYS[action].route),
              },
            })),
          };
        },
        // Asking for the till opens its day.
        open: () => Promise.resolve(),
        close: async (counts) => {
          const { id } = await call<{ id: string }>("treasury.session.close", {
            counts,
          });
          closed.current = id;
        },
        print: () =>
          printPaper({ output: OUTPUT.dayEnd, record: closed.current }),
      }}
      onDone={() => navigation.navigate({ view: "cash", tab: "day-end" })}
    />
  );
};

/** Gün sonu: before the day's first sale there is nothing to close. */
const DayEndPage = (): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const { data, error, isLoading, reload } = useLoad(
    () => call<BusinessDayState>("core.businessDay.state"),
    []
  );
  return (
    <PatternState
      isLoading={isLoading && data === null}
      error={error}
      onRetry={reload}
    >
      {data?.open == null ? (
        <EmptyState
          title="Kapatılacak gün yok."
          description="Satış yapınca gün sonu buradan yapılır. Gün sonundan sonra yapılan satış da o günün tarihine yazılır."
          action={
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() =>
                navigation.navigate({ view: "cash", tab: "day-end" })
              }
            >
              Geçmiş gün sonları
            </Button>
          }
        />
      ) : (
        <DayEndWizard />
      )}
    </PatternState>
  );
};

export { DayEndPage };
