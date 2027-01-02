import {
  ReasonDialog,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  LeaveQuestion,
  Page,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import {
  omit,
  OUTPUT,
  PURCHASE_STATUSES,
  qtyText,
} from "@handijitcom/engine-restaurant";
import type { PurchaseOrderDetail } from "@handijitcom/engine-restaurant";
import {
  Alert,
  ConfirmDialog,
  DataTable,
  DateField,
  Field,
  formatDate,
  FormGrid,
  FormGridItem,
  Input,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useEffect, useState } from "react";

import { Fact, moneyText, useRun, useWrite } from "../kit";
import { editIn, readOnly, useCellWrite } from "../parts/cells";
import { PersonField } from "../parts/picker";
import type { Route } from "../routes";
import {
  BoughtLines,
  EMPTY,
  boughtPriceCell,
  boughtQtyCell,
  linesOf,
  PaperTotals,
  priceText,
  useBoughtLines,
} from "../stock/bought-lines";
import type { Bought, PaperWords } from "../stock/bought-lines";

type Line = PurchaseOrderDetail["lines"][number];
type Came = PurchaseOrderDetail["goods"][number];

const WORDS: PaperWords = {
  qty: "Miktar",
  list: "Sipariş edilen malzemeler",
  empty: "Henüz malzeme eklenmedi.",
  hasDays: false,
};
const LIST: Route = { view: "stock", tab: "orders" };

const OrderForm = ({
  initial,
  order,
}: {
  /** The draft that is written over; null: a new one. */
  readonly order: PurchaseOrderDetail | null;
  readonly initial: readonly Bought[];
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const write = useWrite();
  const form = useFormSave(["supplier", "deliveryDate"]);
  const [supplier, setSupplier] = useState(order?.supplierId ?? null);
  const [deliveryDate, setDeliveryDate] = useState(order?.deliveryDate ?? "");
  const [note, setNote] = useState(order?.note ?? "");
  const bought = useBoughtLines(initial, order?.vatCorrections);
  const { corrections, draft, lines } = bought;
  const [started] = useState(corrections);
  const [saved, setSaved] = useState<string | null>(null);
  // Left only after the guard saw that nothing is unsaved any more.
  useEffect(() => {
    if (saved !== null)
      navigation.replace({ view: "purchase-order", id: saved });
  }, [navigation, saved]);
  const save = (): Promise<boolean> =>
    form.run(async () => {
      const { id } = await write<{ id: string }>(
        "inventory.order.save",
        {
          draft:
            order === null ? null : { id: order.id, version: order.version },
          supplier,
          deliveryDate: deliveryDate === "" ? null : deliveryDate,
          note,
          vatCorrections: corrections,
          lines: lines.map(({ material, ...line }) => ({
            ...omit(line, "key", "ordered", "expiresOn"),
            material: material.id,
          })),
        },
        { done: "Sipariş taslağı kaydedildi." }
      );
      setSaved(id);
    });
  const missing =
    supplier === null
      ? "Önce tedarikçiyi seçin."
      : lines.length === 0
        ? "Önce malzemeleri listeye ekleyin."
        : undefined;
  return (
    <Page
      title={order === null ? "Yeni sipariş" : "Siparişi düzenle"}
      testId="purchase-order-edit"
      layout="scroll"
      actions={
        <WriteButton
          type="button"
          variant={UIVariant.PRIMARY}
          isLoading={form.isSaving}
          disabled={missing !== undefined}
          disabledReason={missing ?? ""}
          onClick={() => void save()}
        >
          Kaydet
        </WriteButton>
      }
    >
      <LeaveQuestion
        isDirty={
          saved === null &&
          (lines !== initial ||
            corrections !== started ||
            draft !== EMPTY ||
            supplier !== (order?.supplierId ?? null) ||
            deliveryDate !== (order?.deliveryDate ?? "") ||
            note !== (order?.note ?? ""))
        }
      />
      <div className="restaurant-stack">
        {form.error !== null && <Alert tone="danger">{form.error}</Alert>}
        <ContentCard title="Sipariş">
          <FormGrid>
            <FormGridItem span={6}>
              <PersonField
                isRequired
                kind="supplier"
                value={supplier}
                error={form.fieldError("supplier")}
                onChange={setSupplier}
              />
            </FormGridItem>
            <FormGridItem span={3}>
              <Field
                label="Teslim tarihi"
                error={form.fieldError("deliveryDate")}
              >
                {(control) => (
                  <DateField
                    {...control}
                    min={today()}
                    value={deliveryDate}
                    onChange={(event) => setDeliveryDate(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={12}>
              <Field label="Not">
                {(control) => (
                  <Input
                    {...control}
                    value={note}
                    maxLength={300}
                    onChange={(event) => setNote(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
          </FormGrid>
        </ContentCard>
        <BoughtLines
          {...bought}
          title="Malzeme"
          date={today()}
          hasVat={false}
          words={WORDS}
        />
      </div>
    </Page>
  );
};

/** Sipariş yaz: a new order, or a draft written over. */
const PurchaseOrderEditPage: FC<{ readonly id?: string }> = ({ id }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const load = useLoad(async () => {
    if (id === undefined) return { order: null, initial: [] };
    const order = await call<PurchaseOrderDetail>("inventory.order.detail", {
      order: id,
    });
    const lines = await linesOf(call, order, ({ qty }) => qty);
    return {
      order,
      initial: lines.map((line) => ({ ...line, ordered: null })),
    };
  }, [id]);
  return load.data === null ? (
    <RecordPage
      testId="purchase-order-edit"
      title="Sipariş"
      back={{ label: "Siparişler", onClick: () => navigation.navigate(LIST) }}
      isLoading={load.isLoading}
      error={load.error}
      onRetry={load.reload}
      tabs={[]}
    />
  ) : (
    <OrderForm {...load.data} />
  );
};

/** An order to a supplier: changed while it is a draft, received once it is given. */
const PurchaseOrderPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const { run } = useRun();
  const write = useWrite();
  const cell = useCellWrite();
  const [dialog, setDialog] = useState<
    "cancel" | "close" | "give" | "remove" | null
  >(null);
  const load = useLoad(
    () => call<PurchaseOrderDetail>("inventory.order.detail", { order: id }),
    [id]
  );
  const back = {
    label: "Siparişler",
    onClick: () => navigation.navigate(LIST),
  };
  const { data: order } = load;
  if (order === null)
    return (
      <RecordPage
        testId="purchase-order"
        title="Sipariş"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const { status, supplierId, version } = order;
  const isDraft = status === "draft";
  const isAwaited = status === "given" || status === "partial";
  const said = PURCHASE_STATUSES.find(({ value }) => value === status);
  const close = (): void => setDialog(null);
  /** A draft's line is written the way its form writes it: with the whole order. */
  const change = (
    { id: line }: Line,
    values: Partial<Pick<Line, "qty" | "unitPrice">>
  ): Promise<string | null> =>
    cell(
      "inventory.order.save",
      {
        draft: { id, version },
        supplier: supplierId,
        deliveryDate: order.deliveryDate,
        note: order.note,
        vatCorrections: order.vatCorrections,
        lines: order.lines.map((one) => ({
          material: one.materialId,
          pack: one.pack,
          qty: one.qty,
          unitPrice: one.unitPrice,
          vatRate: one.vatRate,
          ...(one.id === line ? values : {}),
        })),
      },
      load.reload
    );
  const act = async (
    name: "close" | "give" | "reopen",
    done: string
  ): Promise<void> => {
    await run(
      `inventory.order.${name}`,
      { order: id, ...(name === "give" ? { version } : {}) },
      { done }
    );
    close();
    load.reload();
  };
  return (
    <>
      <RecordPage
        testId="purchase-order"
        title={
          order.number === null ? "Sipariş taslağı" : `Sipariş ${order.number}`
        }
        status={{ label: said?.label ?? "", tone: said?.tone ?? "neutral" }}
        meta={`${order.supplier} · ${formatDate(order.date)} · ${moneyText(order.total)}`}
        back={back}
        {...(isDraft
          ? {
              nextStep: {
                label: "Sipariş ver",
                isWrite: true,
                onClick: () => setDialog("give"),
              },
            }
          : isAwaited
            ? {
                nextStep: {
                  label: "Mal geldi",
                  isWrite: true,
                  onClick: () =>
                    navigation.navigate({ view: "receive", order: id }),
                },
              }
            : {})}
        actions={
          isDraft
            ? [
                {
                  id: "edit",
                  label: "Düzenle",
                  isWrite: true,
                  onSelect: () =>
                    navigation.navigate({ view: "purchase-order-edit", id }),
                },
              ]
            : [
                {
                  id: "print",
                  label: "Yazdır",
                  onSelect: () =>
                    print({ output: OUTPUT.purchaseOrder, record: id }),
                },
              ]
        }
        secondaryActions={[
          ...(isDraft
            ? [
                {
                  id: "remove",
                  label: "Sil",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("remove"),
                },
              ]
            : []),
          ...(status === "partial"
            ? [
                {
                  id: "close",
                  label: "Kalanı bekleme",
                  isWrite: true,
                  onSelect: () => setDialog("close"),
                },
              ]
            : []),
          ...(status === "closed"
            ? [
                {
                  id: "reopen",
                  label: "Kalanı yeniden bekle",
                  isWrite: true,
                  onSelect: () =>
                    act("reopen", "Siparişin kalanı yeniden bekleniyor."),
                },
              ]
            : []),
          ...(status === "given"
            ? [
                {
                  id: "cancel",
                  label: "İptal et",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("cancel"),
                },
              ]
            : []),
        ]}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                {status === "cancelled" && (
                  <Alert tone="info">
                    {`Bu sipariş iptal edildi: ${order.cancelReason ?? ""}`}
                  </Alert>
                )}
                <ContentCard title="Sipariş">
                  <FormGrid>
                    <Fact
                      label="Tedarikçi"
                      value={
                        <Reference
                          text={order.supplier}
                          onOpen={() =>
                            navigation.navigate({
                              view: "person",
                              id: supplierId,
                            })
                          }
                        />
                      }
                    />
                    <Fact
                      label="Teslim tarihi"
                      value={
                        order.deliveryDate === null
                          ? null
                          : formatDate(order.deliveryDate)
                      }
                    />
                    <Fact span={12} label="Not" value={order.note} />
                  </FormGrid>
                </ContentCard>
                <TableCard
                  title="Malzemeler"
                  totals={
                    <PaperTotals
                      subtotal={order.subtotal}
                      taxes={order.taxes}
                      total={order.total}
                    />
                  }
                >
                  <DataTable<Line>
                    label="Malzemeler"
                    rows={[...order.lines]}
                    getRowKey={(line) => line.id}
                    columns={readOnly("final", [
                      {
                        key: "name",
                        isWrapped: true,
                        label: "Malzeme",
                        isAlwaysVisible: true,
                        render: ({ materialId, name }) => (
                          <Reference
                            text={name}
                            onOpen={() =>
                              navigation.navigate({
                                view: "material",
                                id: materialId,
                              })
                            }
                          />
                        ),
                      },
                      {
                        key: "qty",
                        label: "Sipariş edilen",
                        isNumeric: true,
                        isAlwaysVisible: true,
                        render: ({ qty, unit }) => qtyText(qty, unit),
                        edit: editIn(
                          {
                            draw: (slot) =>
                              boughtQtyCell<Line>(slot.row.unit, (line, qty) =>
                                change(line, { qty })
                              ).draw(slot),
                          },
                          () => isDraft
                        ),
                      },
                      ...(isDraft || status === "cancelled"
                        ? []
                        : [
                            {
                              key: "waiting",
                              label:
                                status === "closed" ? "Gelmeyen" : "Beklenen",
                              isNumeric: true,
                              isAlwaysVisible: true,
                              render: ({ unit, waiting }: Line) =>
                                waiting === 0 ? "–" : qtyText(waiting, unit),
                            },
                          ]),
                      {
                        key: "price",
                        label: "Birim fiyat",
                        isMoney: true,
                        render: ({ unitPrice }) => priceText(unitPrice),
                        edit: editIn(
                          boughtPriceCell<Line>((line, unitPrice) =>
                            change(line, { unitPrice })
                          ),
                          () => isDraft
                        ),
                      },
                      {
                        key: "amount",
                        label: "Tutar",
                        isMoney: true,
                        isAlwaysVisible: true,
                        render: ({ amount }) => moneyText(amount),
                      },
                    ])}
                  />
                </TableCard>
                {order.goods.length > 0 && (
                  <TableCard title="Bu siparişten gelenler">
                    <DataTable<Came>
                      label="Gelenler"
                      rows={[...order.goods]}
                      getRowKey={(row) => row.id}
                      onRowActivate={(row) =>
                        navigation.navigate({ view: "goods", id: row.id })
                      }
                      columns={readOnly("final", [
                        {
                          key: "date",
                          label: "Tarih",
                          isAlwaysVisible: true,
                          render: ({ date }) => formatDate(date),
                        },
                        {
                          key: "no",
                          label: "Belge no",
                          render: ({ docNo }) => (docNo === "" ? "–" : docNo),
                        },
                        {
                          key: "total",
                          label: "Tutar",
                          isMoney: true,
                          isAlwaysVisible: true,
                          render: ({ total }) => moneyText(total),
                        },
                      ])}
                    />
                  </TableCard>
                )}
              </>
            ),
          },
        ]}
      />
      <ConfirmDialog
        isOpen={dialog === "give"}
        variant="neutral"
        title="Sipariş verilsin mi?"
        description="Sipariş numara alır ve bundan sonra değişmez. Yazdırıp ya da PDF olarak tedarikçiye iletebilirsiniz."
        confirmLabel="Sipariş ver"
        onClose={close}
        onConfirm={() => act("give", "Sipariş verildi.")}
      />
      <ConfirmDialog
        isOpen={dialog === "close"}
        variant="neutral"
        title="Kalan beklenmesin mi?"
        description="Gelmeyenler yeniden Alınacaklar’a girer. Sonradan gelirse siparişi yeniden bekletebilirsiniz."
        confirmLabel="Kalanı bekleme"
        onClose={close}
        onConfirm={() => act("close", "Siparişin kalanı beklenmiyor.")}
      />
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title="Sipariş taslağı silinsin mi?"
        description="Tedarikçiye verilmemiş bu taslak kaldırılır."
        confirmLabel="Taslağı sil"
        onClose={close}
        onConfirm={async () => {
          const answer = await run(
            "inventory.order.remove",
            { order: id, version },
            { done: "Sipariş taslağı silindi." }
          );
          close();
          if (answer !== undefined) navigation.replace(LIST);
        }}
      />
      {dialog === "cancel" && (
        <ReasonDialog
          title="Sipariş iptal edilsin mi?"
          description="Malzemeler beklenmez, yeniden Alınacaklar’a girer."
          submitLabel="Siparişi iptal et"
          onClose={close}
          onSubmit={async (reason) => {
            await write(
              "inventory.order.cancel",
              { order: id, reason },
              { done: "Sipariş iptal edildi." }
            );
            close();
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { PurchaseOrderEditPage, PurchaseOrderPage };
