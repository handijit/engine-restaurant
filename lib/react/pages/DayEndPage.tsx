import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { PatternState, useNavigation } from "@handijitcom/app-kit/react";
import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import type { CashClosePort } from "@handijitcom/domain-treasury/react";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import type {
  BusinessDayState,
  DayBlocker,
} from "@handijitcom/engine-restaurant";
import { Alert, Button, EmptyState, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import { usePrintPaper } from "../devices";
import { moneyText } from "../kit";
import type { Route } from "../routes";

/** The day as `treasury.session.read` answers it: a blocker names what opens it. */
type ReadDay = Omit<Awaited<ReturnType<CashClosePort["read"]>>, "blockers"> & {
  readonly blockers: readonly DayBlocker[];
  /** The tips that wait to be given out: they are in the till, and no part of its sum. */
  readonly tips: number;
};

const WAYS: Readonly<
  Record<
    DayBlocker["action"],
    { readonly label: string; readonly route: Route }
  >
> = {
  orders: {
    label: "Göster",
    route: { view: "cash", tab: "orders", status: "open" },
  },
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
  const [tips, setTips] = useState(0);
  return (
    <div className="restaurant-stack">
      {tips > 0 && (
        <Alert tone="info" variant="inline">
          {`Dağıtılacak bahşiş ${moneyText(tips)}. Çalışanların parasıdır; aşağıdaki toplama eklenmez.`}
        </Alert>
      )}
      <CashCloseWizard
        port={{
          read: async () => {
            const { tips: waiting, ...day } = await call<ReadDay>(
              "treasury.session.read"
            );
            setTips(waiting);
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
          close: async (counts, yes) => {
            const { id } = await call<{ id: string }>(
              "treasury.session.close",
              // A question's yes ("Kasada 4.500 TL eksik …") goes with each till.
              { counts: counts.map((count) => ({ ...count, ...yes })) }
            );
            closed.current = id;
          },
          print: () =>
            printPaper({ output: OUTPUT.dayEnd, record: closed.current }),
        }}
        onDone={() => navigation.navigate({ view: "cash", tab: "day-end" })}
      />
    </div>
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
