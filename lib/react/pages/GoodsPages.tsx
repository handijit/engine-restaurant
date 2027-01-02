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
import { useAccept } from "@handijitcom/domain-treasury/react";
import { omit, qtyText } from "@handijitcom/engine-restaurant";
import type {
  GoodsDetail,
  PurchaseOrderDetail,
} from "@handijitcom/engine-restaurant";
import {
  Alert,
  Checkbox,
  DataTable,
  DateField,
  Field,
  formatDate,
  FormGrid,
  FormGridItem,
  Input,
  ReadOnlyValue,
  SegmentedControl,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useEffect, useState } from "react";

import { ActionDialog } from "../action-dialog";
import { Fact, moneyText, useWrite } from "../kit";
import { PersonField } from "../parts/picker";
import { useTenders } from "../parts/tender";
import type { Route } from "../routes";
import {
  BoughtLines,
  EMPTY,
  hasNoDay,
  lastPrice,
  linesOf,
  PaperTotals,
  priceText,
  useBoughtLines,
} from "../stock/bought-lines";
import type { Bought, PaperWords } from "../stock/bought-lines";
import { QtyInput } from "../stock/fields";
import { PlaceField, usePlaces } from "../stock/places";
import { readOnly } from "../parts/cells";

/** Each material goes to the depot it is kept in. */
const OWN_PLACE = "own";
const WORDS: PaperWords = {
  qty: "Gelen miktar",
  list: "Gelen malzemeler",
  empty: "Henüz malzeme eklenmedi.",
  hasDays: true,
};
/** Not paid now. */
const LATER = "later";

/** Mal kabul: what came, from whom and for how much; the stock and the debt follow. */
const ReceiveForm = ({
  initial,
  order,
}: {
  /** The order it comes of, and what is still waited for of it. */
  readonly order: PurchaseOrderDetail | null;
  readonly initial: readonly Bought[];
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const ask = useAccept();
  const write = useWrite();
  const { read: tendersRead, tenders } = useTenders();
  const [supplier, setSupplier] = useState(order?.supplierId ?? null);
  const [date, setDate] = useState(today());
  const [docNo, setDocNo] = useState("");
  const [note, setNote] = useState("");
  const [hasVat, setHasVat] = useState(false);
  const { places, read: placesRead } = usePlaces();
  const [place, setPlace] = useState(OWN_PLACE);
  const [paid, setPaid] = useState(LATER);
  const bought = useBoughtLines(initial);
  const { corrections, draft, lines } = bought;
  const form = useFormSave(["date", "docNo"]);
  const [saved, setSaved] = useState<string | null>(null);
  // Left only after the guard saw that nothing is unsaved any more.
  useEffect(() => {
    if (saved !== null) navigation.replace({ view: "goods", id: saved });
  }, [navigation, saved]);
  const save = (): Promise<boolean> =>
    form.run(async () => {
      const input = {
        supplier,
        date,
        docNo,
        note,
        pricesIncludeVat: hasVat,
        vatCorrections: corrections,
        warehouse: place === OWN_PLACE ? null : place,
        order: order?.id ?? null,
        tender: paid === LATER ? null : paid,
        lines: lines.map(({ material, ordered, ...line }) => ({
          ...omit(line, "key"),
          material: material.id,
          orderLine: ordered?.line ?? null,
        })),
      };
      const { id } = await ask(input, (yes) =>
        write<{ id: string }>(
          "inventory.receive",
          { ...input, ...yes },
          { done: "Mal kabul yazıldı, stok arttı." }
        )
      );
      setSaved(id);
    });
  const ways = tenders.filter(
    ({ kind }) => kind === "cash" || kind === "transfer"
  );
  const isDirty =
    saved === null &&
    (lines !== initial ||
      draft !== EMPTY ||
      docNo !== "" ||
      supplier !== (order?.supplierId ?? null));
  const dayless = lines.find((line) => hasNoDay(line, WORDS));
  return (
    <Page
      title="Yeni mal kabul"
      testId="receive"
      layout="scroll"
      actions={
        <WriteButton
          type="button"
          variant={UIVariant.PRIMARY}
          isLoading={form.isSaving}
          reads={[tendersRead, placesRead]}
          disabled={lines.length === 0 || dayless !== undefined}
          disabledReason={
            dayless === undefined
              ? "Önce gelen malzemeleri listeye ekleyin."
              : `${dayless.material.name} için son kullanma tarihini yazın.`
          }
          onClick={() => void save()}
        >
          Kaydet
        </WriteButton>
      }
    >
      <LeaveQuestion isDirty={isDirty} />
      <div className="restaurant-stack">
        {form.error !== null && <Alert tone="danger">{form.error}</Alert>}
        <ContentCard title="Belge">
          <FormGrid>
            <FormGridItem span={6}>
              {order === null ? (
                <PersonField
                  kind="supplier"
                  value={supplier}
                  onChange={setSupplier}
                  hint="Pazardan alınanda boş bırakılabilir."
                />
              ) : (
                <ReadOnlyValue
                  label="Tedarikçi"
                  value={`${order.supplier}, sipariş ${order.number ?? ""}`}
                />
              )}
            </FormGridItem>
            <FormGridItem span={3}>
              <Field label="Belge no" error={form.fieldError("docNo")}>
                {(control) => (
                  <Input
                    {...control}
                    value={docNo}
                    maxLength={60}
                    onChange={(event) => setDocNo(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={3}>
              <Field label="Tarih" isRequired error={form.fieldError("date")}>
                {(control) => (
                  <DateField
                    {...control}
                    max={today()}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={6}>
              <Field label="Ödeme">
                {(control) => (
                  <SegmentedControl
                    {...control}
                    label="Ödeme"
                    options={[
                      {
                        value: LATER,
                        label:
                          supplier === null ? "Sonra ödenecek" : "Borca yaz",
                      },
                      ...ways.map(({ id, name }) => ({
                        value: id,
                        label: name,
                      })),
                    ]}
                    value={paid}
                    onChange={setPaid}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={6}>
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
            {places.length > 1 && (
              <PlaceField
                span={6}
                label="Konulacağı yer"
                options={[
                  { id: OWN_PLACE, label: "Her malzeme kendi deposuna" },
                  ...places.map(({ id, name }) => ({ id, label: name })),
                ]}
                value={place}
                onChange={setPlace}
              />
            )}
            <FormGridItem span={12}>
              <Checkbox
                label="Fiyatlar KDV dahil"
                checked={hasVat}
                // The prices of the list were written one way.
                disabled={lines.length > 0}
                onChange={(event) => {
                  setHasVat(event.target.checked);
                  bought.write({
                    ...draft,
                    unitPrice:
                      draft.material === null
                        ? draft.unitPrice
                        : lastPrice(
                            draft.material,
                            draft.pack,
                            event.target.checked
                          ),
                  });
                }}
              />
            </FormGridItem>
          </FormGrid>
        </ContentCard>
        <BoughtLines
          {...bought}
          title="Gelen malzeme"
          date={date}
          hasVat={hasVat}
          words={WORDS}
        />
      </div>
    </Page>
  );
};

/** Mal kabul, on an empty page or with what an order still waits for. */
const ReceivePage: FC<{ readonly order?: string }> = ({ order }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const load = useLoad(async () => {
    if (order === undefined) return { order: null, initial: [] };
    const detail = await call<PurchaseOrderDetail>("inventory.order.detail", {
      order,
    });
    return {
      order: detail,
      initial: await linesOf(call, detail, (line) => line.waiting),
    };
  }, [order]);
  return load.data === null ? (
    <RecordPage
      testId="receive"
      title="Yeni mal kabul"
      back={{
        label: "Mal kabul",
        onClick: () => navigation.navigate({ view: "stock", tab: "goods" }),
      }}
      isLoading={load.isLoading}
      error={load.error}
      onRetry={load.reload}
      tabs={[]}
    />
  ) : (
    <ReceiveForm {...load.data} />
  );
};

type GoodsLine = GoodsDetail["lines"][number];

/** İade et: what goes back to the supplier; the stock and the debt fall with it. */
const ReturnDialog = ({
  goods: { id, lines, supplier },
  onClose,
  onDone,
}: {
  readonly goods: GoodsDetail;
  readonly onClose: () => void;
  readonly onDone: (id: string) => void;
}): ReactElement => {
  const write = useWrite();
  const [parts, setParts] = useState<Readonly<Record<string, number | null>>>(
    {}
  );
  const [note, setNote] = useState("");
  const asked = Object.entries(parts).filter(([, qty]) => (qty ?? 0) > 0);
  return (
    <ActionDialog
      title="Tedarikçiye iade et"
      size="standard"
      {...(supplier === null ? {} : { description: supplier })}
      submitLabel="İade et"
      fields={["lines"]}
      isDirty={asked.length > 0 || note !== ""}
      missing={asked.length === 0 ? "İade edilen miktarı yazın." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        const back = await write<{ id: string }>(
          "inventory.goods.return",
          {
            goods: id,
            note,
            lines: asked.map(([line, qty]) => ({ line, qty })),
          },
          { done: "İade yazıldı, stok ve borç azaldı." }
        );
        onDone(back.id);
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <ul className="restaurant-shares">
              {lines
                .filter(({ returnable }) => returnable > 0)
                .map(({ id: line, name, returnable, unit }) => (
                  <li key={line}>
                    <span>{`${name}, en çok ${qtyText(returnable, unit)}`}</span>
                    <QtyInput
                      aria-label={`İade: ${name}`}
                      className="restaurant-number"
                      unit={unit}
                      max={returnable}
                      value={parts[line] ?? null}
                      onChange={(qty) => setParts({ ...parts, [line]: qty })}
                    />
                  </li>
                ))}
            </ul>
          </FormGridItem>
          {problem("lines") !== undefined && (
            <FormGridItem span={12}>
              <Alert tone="danger" variant="inline">
                {problem("lines")}
              </Alert>
            </FormGridItem>
          )}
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
        </>
      )}
    </ActionDialog>
  );
};

/** A delivery or a return as it was written; it is taken back, never changed. */
const GoodsPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const write = useWrite();
  const [dialog, setDialog] = useState<"return" | "reverse" | null>(null);
  const load = useLoad(
    () => call<GoodsDetail>("inventory.goods.detail", { goods: id }),
    [id]
  );
  const back = {
    label: "Mal kabul",
    onClick: () => navigation.navigate({ view: "stock", tab: "goods" }),
  };
  const { data: goods } = load;
  if (goods === null)
    return (
      <RecordPage
        testId="goods"
        title="Mal kabul"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const isReturn = goods.kind === "return";
  const isReversed = goods.reversedAt !== null;
  const what = isReturn ? "Tedarikçiye iade" : "Mal kabul";
  const canReturn =
    !isReturn &&
    !isReversed &&
    goods.contactId !== null &&
    goods.lines.some(({ returnable }) => returnable > 0);
  const { contactId, orderId, orderNo, returnOf, supplier } = goods;
  return (
    <>
      <RecordPage
        testId="goods"
        title={[what, goods.docNo].filter(Boolean).join(" ")}
        status={
          isReversed
            ? { label: "Geri alındı", tone: "neutral" }
            : isReturn
              ? { label: "İade edildi", tone: "warning" }
              : { label: "Stoğa girdi", tone: "success" }
        }
        meta={`${formatDate(goods.date)} · ${moneyText(goods.total)}`}
        back={back}
        {...(canReturn
          ? {
              nextStep: {
                label: "Tedarikçiye iade et",
                isWrite: true,
                onClick: () => setDialog("return"),
              },
            }
          : {})}
        secondaryActions={
          isReversed
            ? []
            : [
                {
                  id: "reverse",
                  label: "Geri al",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("reverse"),
                },
              ]
        }
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                {isReversed && (
                  <Alert tone="info">
                    {`Bu kayıt geri alındı: ${goods.reverseReason}`}
                  </Alert>
                )}
                <ContentCard title="Belge">
                  <FormGrid>
                    <Fact
                      label="Tedarikçi"
                      value={
                        contactId === null || supplier === null ? null : (
                          <Reference
                            text={supplier}
                            onOpen={() =>
                              navigation.navigate({
                                view: "person",
                                id: contactId,
                              })
                            }
                          />
                        )
                      }
                    />
                    <Fact label="Belge no" value={goods.docNo} />
                    {!isReturn && (
                      <Fact
                        label="Ödeme"
                        value={
                          goods.isPaid
                            ? "Alırken ödendi"
                            : contactId === null
                              ? "Kasaya yazılmadı"
                              : "Tedarikçinin hesabına yazıldı"
                        }
                      />
                    )}
                    {orderId !== null && (
                      <Fact
                        label="Sipariş"
                        value={
                          <Reference
                            text={orderNo ?? "Siparişi aç"}
                            onOpen={() =>
                              navigation.navigate({
                                view: "purchase-order",
                                id: orderId,
                              })
                            }
                          />
                        }
                      />
                    )}
                    {returnOf !== null && (
                      <Fact
                        label="Hangi mal kabulden"
                        value={
                          <Reference
                            text="Mal kabulü aç"
                            onOpen={() =>
                              navigation.navigate({
                                view: "goods",
                                id: returnOf,
                              })
                            }
                          />
                        }
                      />
                    )}
                    <Fact span={12} label="Not" value={goods.note} />
                  </FormGrid>
                </ContentCard>
                <TableCard
                  title="Malzemeler"
                  totals={
                    <PaperTotals
                      subtotal={goods.subtotal}
                      taxes={goods.taxes}
                      total={goods.total}
                    />
                  }
                >
                  <DataTable<GoodsLine>
                    label="Malzemeler"
                    rows={[...goods.lines]}
                    getRowKey={(line) => line.id}
                    columns={readOnly("final", [
                      {
                        key: "name",
                        isWrapped: true,
                        label: "Malzeme",
                        isAlwaysVisible: true,
                        render: ({ expiresOn, materialId, name }) => (
                          <div className="restaurant-cell">
                            <Reference
                              text={name}
                              onOpen={() =>
                                navigation.navigate({
                                  view: "material",
                                  id: materialId,
                                })
                              }
                            />
                            {expiresOn !== null && (
                              <span>{`Son kullanma ${formatDate(expiresOn)}`}</span>
                            )}
                          </div>
                        ),
                      },
                      {
                        key: "qty",
                        label: "Miktar",
                        isNumeric: true,
                        isAlwaysVisible: true,
                        render: ({ qty, unit }) => qtyText(qty, unit),
                      },
                      {
                        key: "price",
                        label: "Birim fiyat",
                        isMoney: true,
                        render: ({ unitPrice }) => priceText(unitPrice),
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
                {goods.returns.length > 0 && (
                  <TableCard title="Bu mal kabulden iadeler">
                    <DataTable<GoodsDetail["returns"][number]>
                      label="İadeler"
                      rows={[...goods.returns]}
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
      {dialog === "return" && (
        <ReturnDialog
          goods={goods}
          onClose={() => setDialog(null)}
          onDone={(made) => navigation.navigate({ view: "goods", id: made })}
        />
      )}
      {dialog === "reverse" && (
        <ReasonDialog
          title={`${what} geri alınsın mı?`}
          description={
            isReturn
              ? "Malzemeler stoğa, tutar tedarikçinin hesabına döner."
              : "Malzemeler stoktan, tutar tedarikçinin hesabından ya da ödendiyse kasadan geri alınır."
          }
          submitLabel="Geri al"
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await write(
              "inventory.goods.reverse",
              { goods: id, reason },
              { done: `${what} geri alındı.` }
            );
            setDialog(null);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { GoodsPage, ReceivePage };
