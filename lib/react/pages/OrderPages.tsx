import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  hasOpenDialog,
  Page,
  PatternState,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useBarcodeScanner } from "@handijitcom/devices/react";
import { ONE, OUTPUT } from "@handijitcom/engine-restaurant";
import type {
  FloorPlan,
  GridProduct,
  OrderAnswer,
  OrderView,
  PlanTable,
  SaleCard,
  SalesGrid,
} from "@handijitcom/engine-restaurant";
import {
  Alert,
  Button,
  ChipGroup,
  EmptyState,
  SegmentedControl,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement, ReactNode } from "react";
import { useState } from "react";

import { useAddressSlip } from "../delivery/slip";
import { useDrawer, usePrintPaper } from "../devices";
import { moneyText, useRun } from "../kit";
import { ChoiceDialog } from "../order/choice-dialog";
import { CancelDialog } from "../order/cancel-dialog";
import { ExceptionDialog, LineDialog } from "../order/line-dialogs";
import { MoveDialog } from "../order/move-dialog";
import { OffDialog } from "../order/off-dialog";
import { OrderDialog } from "../order/order-dialog";
import { isAway, OrderPanel } from "../order/order-panel";
import type { OrderDialogOf } from "../order/order-panel";
import { PayDialog } from "../order/pay-dialog";
import type { Paid } from "../order/pay-dialog";
import { PaymentsDialog } from "../order/payments-dialog";
import { ProductGrid } from "../order/product-grid";
import { useOrder } from "../order/use-order";
import type { Opening, OrderWork } from "../order/use-order";
import { useTypedCount } from "../order/use-typed-count";
import type { Route } from "../routes";
import { useOtherWindow, useRepeat } from "../use-repeat";

type Reserved = NonNullable<PlanTable["reserved"]>;

const EVERY_SECONDS = 20;

const paidText = (credit: Paid["credit"]): string =>
  credit === "all"
    ? "Veresiye yazıldı"
    : credit === "some"
      ? "Ödeme alındı, kalanı veresiye yazıldı"
      : "Ödeme alındı";

/** Where an order is taken: the products on the left, the order on the right. */
const Register = ({
  children,
  grid,
  onClosed,
  opening,
  work,
}: {
  /** What is asked before the first dish, in the order's place. */
  readonly opening?: ReactNode;
  /** After the last of it is paid. */
  readonly onClosed: () => void;
  readonly grid: SalesGrid;
  readonly work: OrderWork;
  /** What stands over the products. */
  readonly children?: ReactNode;
}): ReactElement => {
  const { call, has } = useEngine();
  const navigation = useNavigation<Route>();
  const [asked, setAsked] = useState<{
    readonly card: SaleCard;
    readonly count: number;
  } | null>(null);
  const typed = useTypedCount();
  const [dialog, setDialog] = useState<OrderDialogOf | null>(null);
  const hasTables = has("floor");
  const { order } = work;
  const printPaper = usePrintPaper();
  const openDrawer = useDrawer();
  const printSlip = useAddressSlip();
  const printBill = async (): Promise<void> => {
    try {
      const { bill, seq } = (await work.change("billing.bill", {
        order: (order as OrderView).id,
      })) as OrderAnswer & { readonly bill: string; readonly seq: number };
      await printPaper({ output: OUTPUT.bill, record: bill });
      if (seq > 1) toast.success(`${String(seq)}. döküm yazdırıldı.`);
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  const paid = ({
    answer: { order: now },
    change,
    credit,
    opensDrawer,
  }: Paid): void => {
    const slip = { output: OUTPUT.paymentSlip, record: now.id };
    const isClosed = now.status === "paid";
    toast.success(
      [
        `${paidText(credit)}${isClosed ? ", sipariş kapandı." : `. Kalan ${moneyText(now.due)}.`}`,
        ...(change > 0 ? [`Para üstü ${moneyText(change)}.`] : []),
      ].join(" "),
      isClosed
        ? {
            action: {
              label: "Dökümü yazdır",
              onClick: () => void printPaper(slip),
            },
          }
        : {}
    );
    if (opensDrawer) void openDrawer();
    if (!isClosed) return;
    // At the counter the guest waits for the slip with the order's number.
    if (now.tables.length === 0 && !isAway(now)) void printPaper(slip, true);
    onClosed();
  };
  // The kitchen marks dishes ready meanwhile.
  const look = (): Promise<void> => work.reload().catch(() => undefined);
  useRepeat(EVERY_SECONDS, () => void look());
  useOtherWindow(() => void look());
  const choose = async ({ asks, id }: GridProduct): Promise<void> => {
    const count = typed.take();
    try {
      if (asks)
        setAsked({
          card: await call<SaleCard>("catalog.card", { product: id }),
          count,
        });
      else await work.add({ product: id, qty: count * ONE });
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  /** A packed product is sold by its barcode. */
  const read = async (code: string): Promise<void> => {
    if (hasOpenDialog()) {
      toast.warning(`${code} eklenmedi; önce açık pencereyi tamamlayın.`);
      return;
    }
    try {
      const id = await call<string | null>("catalog.scan", { code });
      const product = grid.products.find((each) => each.id === id);
      if (product === undefined) toast.warning(`“${code}” bulunamadı.`);
      else await choose(product);
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  // Also one read with the keyboard in a choice that is typed in: it is no text for that box.
  useBarcodeScanner({
    scope: "screen",
    onScan: ({ code }) => void read(code),
  });
  const close = (): void => setDialog(null);
  const goTo = (moved: OrderView): void => {
    const [table] = moved.tables;
    navigation.replace(
      table === undefined
        ? { view: "sale", order: moved.id }
        : { view: "table", id: table.id }
    );
  };
  if (grid.products.length === 0)
    return (
      <EmptyState
        title="Menüde satılacak ürün yok."
        description="Önce Menü bölümünde ürünlerinizi ekleyin."
        action={
          <Button
            type="button"
            variant={UIVariant.PRIMARY}
            onClick={() => navigation.navigate({ view: "menu" })}
          >
            Menüyü aç
          </Button>
        }
      />
    );
  return (
    <div className="restaurant-register">
      <div className="restaurant-register__products">
        {children}
        <ProductGrid
          grid={grid}
          count={typed.count}
          onClearCount={typed.clear}
          onCode={(code) => void read(code)}
          onProduct={choose}
        />
      </div>
      <OrderPanel
        work={work}
        hasTables={hasTables}
        onDialog={setDialog}
        {...(opening === undefined ? {} : { opening })}
        onBill={() =>
          order !== null && isAway(order) ? printSlip(order.id) : printBill()
        }
      />
      {asked !== null && (
        <ChoiceDialog
          card={asked.card}
          initialCount={asked.count}
          onAdd={work.add}
          onClose={() => setAsked(null)}
        />
      )}
      {order !== null && dialog?.kind === "exception" && (
        <ExceptionDialog
          exception={dialog.of}
          order={order}
          work={work}
          onClose={close}
        />
      )}
      {order !== null && dialog?.kind === "move" && (
        <MoveDialog
          move={dialog.of}
          order={order}
          hasTables={hasTables}
          work={work}
          onMoved={goTo}
          onClose={close}
        />
      )}
      {dialog?.kind === "line" && (
        <LineDialog
          line={dialog.line}
          groupId={
            grid.products.find(({ id }) => id === dialog.line.productId)
              ?.groupId
          }
          work={work}
          onClose={close}
        />
      )}
      {order !== null && dialog?.kind === "pay" && (
        <PayDialog
          order={order}
          onPay={(input) => work.change("billing.pay", input)}
          onPaid={paid}
          onClose={close}
        />
      )}
      {order !== null && dialog?.kind === "cancel" && (
        <CancelDialog order={order} work={work} onClose={close} />
      )}
      {order !== null && dialog?.kind === "off" && (
        <OffDialog order={order} work={work} onClose={close} />
      )}
      {order !== null && dialog?.kind === "payments" && (
        <PaymentsDialog order={order.id} work={work} onClose={close} />
      )}
      {order !== null && dialog?.kind === "order" && (
        <OrderDialog order={order} work={work} onClose={close} />
      )}
    </div>
  );
};

const KitchenButton = (): ReactElement => {
  const navigation = useNavigation<Route>();
  return (
    <Button
      type="button"
      variant={UIVariant.SECONDARY}
      onClick={() => navigation.navigate({ view: "kitchen" })}
    >
      Mutfak ekranı
    </Button>
  );
};

/** Whom the empty table is kept for: their order is opened from their reservation. */
const ReservedNote = ({
  onSeated,
  reserved: { at, guests, id, name },
}: {
  readonly reserved: Reserved;
  readonly onSeated: () => void;
}): ReactElement => {
  const { isBusy, run } = useRun();
  return (
    <Alert
      tone="info"
      variant="inline"
      action={
        <WriteButton
          type="button"
          size={UISize.SMALL}
          variant={UIVariant.SECONDARY}
          isLoading={isBusy}
          onClick={() => {
            void run<unknown>(
              "reservations.seat",
              { id },
              { done: "Masa açıldı.", onUndone: onSeated }
            ).then(onSeated);
          }}
        >
          Geldiler, masayı aç
        </WriteButton>
      }
    >
      {`${at} için rezerve: ${name}, ${String(guests)} kişi.`}
    </Alert>
  );
};

const TableRegister = ({
  first,
  grid,
  onSeated,
  reserved,
  table,
}: {
  readonly table: string;
  readonly reserved: Reserved | null;
  /** After the guests it is kept for were seated. */
  readonly onSeated: () => void;
  readonly first: OrderView | null;
  readonly grid: SalesGrid;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const work = useOrder(first, { kind: "table", tableId: table });
  return (
    <Register
      grid={grid}
      work={work}
      // The table is free: its tab goes with its order.
      onClosed={() => navigation.replace({ view: "tables" })}
    >
      {reserved !== null && work.order === null && (
        <ReservedNote reserved={reserved} onSeated={onSeated} />
      )}
    </Register>
  );
};

/** A table's order; the first dish opens it. */
const TablePage: FC<{ readonly id: string }> = ({ id }) => {
  const { call } = useEngine();
  const load = useLoad(async () => {
    const [plan, grid] = await Promise.all([
      call<FloorPlan>("floor.plan"),
      call<SalesGrid>("catalog.sales-grid"),
    ]);
    const table = plan.tables.find((each) => each.id === id);
    const order = table?.order ?? null;
    return {
      name: table?.name ?? "Masa",
      reserved: table?.reserved ?? null,
      grid,
      order:
        order === null
          ? null
          : await call<OrderView>("orders.get", { order: order.id }),
    };
  }, [id]);
  return (
    <Page
      title={load.data?.name ?? "Masa"}
      actions={<KitchenButton />}
      layout="fill"
      testId="table"
    >
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
      >
        {load.data !== null && (
          <TableRegister
            key={load.data.order?.id ?? "empty"}
            table={id}
            reserved={load.data.reserved}
            onSeated={load.reload}
            first={load.data.order}
            grid={load.data.grid}
          />
        )}
      </PatternState>
    </Page>
  );
};

const CounterRegister = ({
  first,
  grid,
  onOrder,
  waiting,
}: {
  readonly first: OrderView | null;
  readonly grid: SalesGrid;
  /** Goes to another open order, or to a new one. */
  readonly onOrder: (order: string | null) => void;
  /** The orders open at the counter when the screen opened. */
  readonly waiting: readonly OrderView[];
}): ReactElement => {
  const [kind, setKind] = useState<Opening["kind"]>("counter");
  const work = useOrder(first, { kind });
  const { order } = work;
  const others = waiting.filter(({ id }) => id !== order?.id);
  return (
    <Register grid={grid} work={work} onClosed={() => onOrder(null)}>
      <div className="restaurant-actions">
        {order === null ? (
          <SegmentedControl
            label="Nerede yenecek"
            options={[
              { value: "counter", label: "Burada" },
              { value: "takeaway", label: "Paket" },
            ]}
            value={kind}
            onChange={setKind}
          />
        ) : (
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => onOrder(null)}
          >
            Yeni sipariş
          </Button>
        )}
        {others.length > 0 && (
          <ChipGroup
            label="Açık siparişler"
            isScrollable
            options={others.map(({ id, name, total }) => ({
              value: id,
              label: `${name}, ${moneyText(total)}`,
            }))}
            value={null}
            onChange={onOrder}
          />
        )}
      </div>
    </Register>
  );
};

/** Satış: an order without a table, eaten here or taken along. */
const SalePage: FC<{ readonly order?: string | null }> = ({ order = null }) => {
  const { call } = useEngine();
  const [asked, setAsked] = useState<{ order: string | null; round: number }>({
    order,
    round: 0,
  });
  const load = useLoad(async () => {
    const [waiting, grid] = await Promise.all([
      call<readonly OrderView[]>("orders.active"),
      call<SalesGrid>("catalog.sales-grid"),
    ]);
    return {
      round: asked.round,
      first: waiting.find(({ id }) => id === asked.order) ?? null,
      waiting,
      grid,
    };
  }, [asked]);
  return (
    <Page title="Satış" actions={<KitchenButton />} layout="fill" testId="sale">
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
      >
        {load.data !== null && (
          <CounterRegister
            key={load.data.round}
            first={load.data.first}
            grid={load.data.grid}
            waiting={load.data.waiting}
            onOrder={(id) => setAsked({ order: id, round: asked.round + 1 })}
          />
        )}
      </PatternState>
    </Page>
  );
};

export { Register, SalePage, TablePage };
