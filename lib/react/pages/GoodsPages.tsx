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
  goodsLineTotal,
  omit,
  ONE,
  qtyText,
} from "@handijitcom/engine-restaurant";
import type { GoodsDetail } from "@handijitcom/engine-restaurant";
import {
  Alert,
  Checkbox,
  DataTable,
  DateField,
  Field,
  formatDate,
  formatPercent,
  FormGrid,
  FormGridItem,
  Input,
  ScaledInput,
  SegmentedControl,
  Select,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useEffect, useState } from "react";

import { ActionDialog } from "../action-dialog";
import { Fact, moneyText, useWrite } from "../kit";
import { PersonField } from "../parts/picker";
import { useTenders } from "../parts/tender";
import type { Route } from "../routes";
import { MaterialField, QtyInput } from "../stock/fields";
import type { MaterialRow } from "../stock/fields";
import { PlaceField, usePlaces } from "../stock/places";

/** The material's own unit, in a list where "" marks an empty box. */
const OWN_UNIT = "own";
/** Each material goes to the depot it is kept in. */
const OWN_PLACE = "own";
/** Not paid now. */
const LATER = "later";

/** What came of a material, while the delivery is written. */
type Came = {
  readonly key: number;
  readonly material: MaterialRow;
  readonly pack: string | null;
  readonly qty: number;
  readonly unitPrice: number;
  readonly vatRate: number;
  readonly expiresOn: string | null;
};
type Draft = {
  readonly material: MaterialRow | null;
  readonly pack: string | null;
  readonly qty: number | null;
  readonly unitPrice: number | null;
  readonly vatRate: number | null;
  readonly expiresOn: string;
};

const EMPTY: Draft = {
  material: null,
  pack: null,
  qty: null,
  unitPrice: null,
  vatRate: null,
  expiresOn: "",
};

const unitText = ({ material, pack }: Pick<Came, "material" | "pack">) =>
  pack ?? material.unit;
const priceText = (price4: number): string =>
  moneyText(Math.round(price4 / 100));

/** What the last delivery cost, in what it is bought in now. */
const lastPrice = (
  { packs, purchase_price, vat_rate }: MaterialRow,
  pack: string | null,
  hasVat: boolean
): number | null => {
  if ((purchase_price ?? 0) === 0) return null;
  const factor = packs.find(({ name }) => name === pack)?.factor ?? ONE;
  const net = ((purchase_price ?? 0) * factor) / ONE;
  return Math.round(hasVat ? (net * (ONE + vat_rate)) / ONE : net);
};

const missingOf = ({
  expiresOn,
  material,
  qty,
  unitPrice,
}: Draft): string | undefined =>
  material === null
    ? "Malzemeyi seçin."
    : (qty ?? 0) === 0
      ? "Gelen miktarı yazın."
      : unitPrice === null
        ? "Birim fiyatı yazın."
        : material.expires && expiresOn === ""
          ? "Son kullanma tarihini yazın."
          : undefined;

/** The line being written: a material, how much came and for how much. */
const LineFields = ({
  draft,
  hasVat,
  onAdd,
  onChange,
}: {
  readonly draft: Draft;
  readonly hasVat: boolean;
  readonly onChange: (draft: Draft) => void;
  readonly onAdd: () => void;
}): ReactElement => {
  const { material, pack } = draft;
  const missing = missingOf(draft);
  return (
    <FormGrid>
      <FormGridItem span={6}>
        <MaterialField
          isBoughtOnly
          value={material}
          onChange={(chosen) => {
            // It mostly comes the way it came before: by the box.
            const first = chosen?.packs[0]?.name ?? null;
            onChange(
              chosen === null
                ? EMPTY
                : {
                    ...draft,
                    material: chosen,
                    pack: first,
                    unitPrice: lastPrice(chosen, first, hasVat),
                    vatRate: chosen.vat_rate,
                    expiresOn: "",
                  }
            );
          }}
        />
      </FormGridItem>
      <FormGridItem span={3}>
        <Field label="Birim">
          {(control) => (
            <Select
              {...control}
              label="Birim"
              isDisabled={material === null}
              options={[
                { value: OWN_UNIT, label: material?.unit ?? "–" },
                ...(material?.packs ?? []).map(({ factor, name }) => ({
                  value: name,
                  label: `${name} (${qtyText(factor, material?.unit)})`,
                })),
              ]}
              value={pack ?? OWN_UNIT}
              onChange={(value) => {
                const chosen = value === OWN_UNIT ? null : value;
                onChange({
                  ...draft,
                  pack: chosen,
                  unitPrice:
                    material === null
                      ? null
                      : lastPrice(material, chosen, hasVat),
                });
              }}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={3}>
        <Field label="Gelen miktar">
          {(control) => (
            <QtyInput
              {...control}
              unit={pack ?? material?.unit ?? ""}
              value={draft.qty}
              onChange={(qty) => onChange({ ...draft, qty })}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={3}>
        <Field label={`Birim fiyat (KDV ${hasVat ? "dahil" : "hariç"})`}>
          {(control) => (
            <ScaledInput
              {...control}
              scaleDigits={4}
              minFractionDigits={2}
              suffix="TL"
              value={draft.unitPrice}
              onChange={(unitPrice) => onChange({ ...draft, unitPrice })}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={3}>
        <Field label="KDV oranı">
          {(control) => (
            <ScaledInput
              {...control}
              scaleDigits={2}
              max={ONE}
              prefix="%"
              value={draft.vatRate}
              onChange={(vatRate) => onChange({ ...draft, vatRate })}
            />
          )}
        </Field>
      </FormGridItem>
      {material?.expires === true && (
        <FormGridItem span={3}>
          <Field label="Son kullanma tarihi" isRequired>
            {(control) => (
              <DateField
                {...control}
                value={draft.expiresOn}
                onChange={(event) =>
                  onChange({ ...draft, expiresOn: event.target.value })
                }
              />
            )}
          </Field>
        </FormGridItem>
      )}
      <FormGridItem span={12}>
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          disabled={missing !== undefined}
          disabledReason={missing ?? ""}
          onClick={onAdd}
        >
          Listeye ekle
        </WriteButton>
      </FormGridItem>
    </FormGrid>
  );
};

/** Mal kabul: what came, from whom and for how much; the stock and the debt follow. */
const ReceivePage: FC = () => {
  const navigation = useNavigation<Route>();
  const write = useWrite();
  const { tenders } = useTenders();
  const [supplier, setSupplier] = useState<string | null>(null);
  const [date, setDate] = useState(today());
  const [docNo, setDocNo] = useState("");
  const [note, setNote] = useState("");
  const [hasVat, setHasVat] = useState(false);
  const places = usePlaces();
  const [place, setPlace] = useState(OWN_PLACE);
  const [paid, setPaid] = useState(LATER);
  const [lines, setLines] = useState<readonly Came[]>([]);
  const [draft, setDraft] = useState(EMPTY);
  const [round, setRound] = useState(0);
  const form = useFormSave(["date", "docNo"]);
  const [saved, setSaved] = useState<string | null>(null);
  // Left only after the guard saw that nothing is unsaved any more.
  useEffect(() => {
    if (saved !== null) navigation.replace({ view: "goods", id: saved });
  }, [navigation, saved]);
  const totalOf = (line: Came): number =>
    goodsLineTotal({ ...line, pricesIncludeVat: hasVat });
  const total = lines.reduce((sum, line) => sum + totalOf(line), 0);
  const add = (): void => {
    const { expiresOn, material, pack, qty, unitPrice, vatRate } = draft;
    setLines([
      ...lines,
      {
        key: round,
        material: material as MaterialRow,
        pack,
        qty: qty as number,
        unitPrice: unitPrice as number,
        vatRate: vatRate ?? 0,
        expiresOn: expiresOn === "" ? null : expiresOn,
      },
    ]);
    setDraft(EMPTY);
    setRound(round + 1);
  };
  const save = (): Promise<boolean> =>
    form.run(async () => {
      const { id } = await write<{ id: string }>(
        "inventory.receive",
        {
          supplier,
          date,
          docNo,
          note,
          pricesIncludeVat: hasVat,
          warehouse: place === OWN_PLACE ? null : place,
          tender: paid === LATER ? null : paid,
          lines: lines.map(({ material, ...line }) => ({
            ...omit(line, "key"),
            material: material.id,
          })),
        },
        { done: "Mal kabul yazıldı, stok arttı." }
      );
      setSaved(id);
    });
  const ways = tenders.filter(
    ({ kind }) => kind === "cash" || kind === "transfer"
  );
  const isDirty =
    saved === null &&
    (lines.length > 0 || draft !== EMPTY || docNo !== "" || supplier !== null);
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
          disabled={lines.length === 0}
          disabledReason="Önce gelen malzemeleri listeye ekleyin."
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
              <PersonField
                kind="supplier"
                value={supplier}
                onChange={setSupplier}
                hint="Pazardan alınanda boş bırakılabilir."
              />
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
                        label: supplier === null ? "Kasaya yazma" : "Borca yaz",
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
                  setDraft({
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
        <ContentCard title="Gelen malzeme">
          <LineFields
            key={round}
            draft={draft}
            hasVat={hasVat}
            onChange={setDraft}
            onAdd={add}
          />
        </ContentCard>
        <TableCard title="Liste">
          <DataTable<Came>
            label="Gelen malzemeler"
            rows={[...lines]}
            getRowKey={({ key }) => String(key)}
            emptyMessage="Henüz malzeme eklenmedi."
            columns={[
              {
                key: "name",
                label: "Malzeme",
                isAlwaysVisible: true,
                render: ({ expiresOn, material }) => (
                  <div className="restaurant-cell">
                    <span>{material.name}</span>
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
                render: (line) => qtyText(line.qty, unitText(line)),
              },
              {
                key: "price",
                label: "Birim fiyat",
                isMoney: true,
                render: ({ unitPrice }) => priceText(unitPrice),
              },
              {
                key: "vat",
                label: "KDV",
                isNumeric: true,
                render: ({ vatRate }) => formatPercent(vatRate / 100),
              },
              {
                key: "total",
                label: "Tutar (KDV dahil)",
                isMoney: true,
                isAlwaysVisible: true,
                render: (line) => moneyText(totalOf(line)),
              },
              {
                key: "drop",
                srLabel: "Çıkar",
                align: "end",
                isAlwaysVisible: true,
                render: ({ key, material }) => (
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    aria-label={`Çıkar: ${material.name}`}
                    onClick={() =>
                      setLines(lines.filter((line) => line.key !== key))
                    }
                  >
                    Çıkar
                  </WriteButton>
                ),
              },
            ]}
          />
          <TotalsList
            items={[
              {
                term: "Toplam (KDV dahil)",
                description: moneyText(total),
                isTotal: true,
              },
            ]}
          />
        </TableCard>
      </div>
    </Page>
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
  const { contactId, returnOf, supplier } = goods;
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
                <TableCard title="Malzemeler">
                  <DataTable<GoodsLine>
                    label="Malzemeler"
                    rows={[...goods.lines]}
                    getRowKey={(line) => line.id}
                    columns={[
                      {
                        key: "name",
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
                        key: "vat",
                        label: "KDV",
                        isNumeric: true,
                        render: ({ vatRate }) => formatPercent(vatRate / 100),
                      },
                      {
                        key: "total",
                        label: "Tutar (KDV dahil)",
                        isMoney: true,
                        isAlwaysVisible: true,
                        render: ({ total }) => moneyText(total),
                      },
                    ]}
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
                      columns={[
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
                      ]}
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
