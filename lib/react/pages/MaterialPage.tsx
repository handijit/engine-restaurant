import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { ONE, qtyText, STOCK_STATES } from "@handijitcom/engine-restaurant";
import type {
  MaterialDetail,
  StockMovement,
} from "@handijitcom/engine-restaurant";
import {
  ChipGroup,
  ConfirmDialog,
  DataTable,
  Field,
  formatDate,
  formatDateTime,
  formatPercent,
  FormGrid,
  FormGridItem,
  Input,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import {
  countText,
  Fact,
  LIST_LIMIT,
  moneyText,
  useRun,
  useWrite,
} from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";
import { QtyInput } from "../stock/fields";
import type { MaterialRow } from "../stock/fields";
import { RecipeTab } from "../stock/recipe-tab";

/** The two cards of a material's page, each with the dialog that changes it. */
const CARDS = {
  what: {
    title: "Malzeme bilgileri",
    fields: [
      "name",
      "unit",
      "is_made",
      "critical",
      "expires",
      "barcode",
      "active",
    ],
  },
  buying: {
    title: "Alış bilgileri",
    fields: ["packs", "purchase_price", "vat_rate"],
  },
} as const;
type Card = keyof typeof CARDS;

type DialogProps = {
  readonly material: MaterialDetail;
  readonly onDone: () => void;
  readonly onClose: () => void;
};

const NoteField = ({
  onChange,
  value,
}: {
  readonly value: string;
  readonly onChange: (note: string) => void;
}): ReactElement => (
  <FormGridItem span={12}>
    <Field label="Açıklama">
      {(control) => (
        <Input
          {...control}
          value={value}
          maxLength={300}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  </FormGridItem>
);

/** Fire yaz: what is thrown away, why, and of which date when it has some. */
const WasteDialog = ({
  material: { id, lots, name, stock, unit },
  onClose,
  onDone,
}: DialogProps): ReactElement => {
  const { call } = useEngine();
  const write = useWrite();
  const reasons = useLoad(
    () => call<readonly { id: string; name: string }[]>("inventory.reasons"),
    []
  );
  const [qty, setQty] = useState<number | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  // What is out of date is what is thrown away most.
  const [lot, setLot] = useState(lots[0]?.id ?? null);
  const [note, setNote] = useState("");
  return (
    <ActionDialog
      title="Fire yaz"
      description={`${name}, stokta ${qtyText(stock, unit)}`}
      submitLabel="Fireyi yaz"
      fields={["qty"]}
      isDirty={qty !== null || reason !== null || note !== ""}
      missing={
        (qty ?? 0) === 0
          ? "Miktarı yazın."
          : reason === null
            ? "Nedenini seçin."
            : undefined
      }
      onClose={onClose}
      onSubmit={async () => {
        await write(
          "inventory.waste",
          { material: id, qty, reason, lot, note },
          { done: "Fire yazıldı." }
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field label="Miktar" isRequired error={problem("qty")}>
              {(control) => (
                <QtyInput
                  {...control}
                  unit={unit}
                  value={qty}
                  onChange={setQty}
                />
              )}
            </Field>
          </FormGridItem>
          {lots.length > 0 && (
            <FormGridItem span={12}>
              <Field label="Son kullanma tarihi">
                {(control) => (
                  <ChipGroup
                    {...control}
                    label="Son kullanma tarihi"
                    options={lots.map(({ expiresOn, id: one, qty: held }) => ({
                      value: one,
                      label: `${formatDate(expiresOn as string)}, ${qtyText(held, unit)}`,
                    }))}
                    value={lot}
                    onChange={(value) => setLot(value ?? lot)}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <Field label="Neden" isRequired>
              {(control) => (
                <ChipGroup
                  {...control}
                  label="Neden"
                  options={(reasons.data ?? []).map((row) => ({
                    value: row.id,
                    label: row.name,
                  }))}
                  value={reason}
                  onChange={setReason}
                />
              )}
            </Field>
          </FormGridItem>
          <NoteField value={note} onChange={setNote} />
        </>
      )}
    </ActionDialog>
  );
};

/** Stok düzelt: how much there really is of one material. */
const AdjustDialog = ({
  material: { id, name, stock, unit },
  onClose,
  onDone,
}: DialogProps): ReactElement => {
  const write = useWrite();
  const [there, setThere] = useState<number | null>(null);
  const [note, setNote] = useState("");
  return (
    <ActionDialog
      title="Stok düzelt"
      description={`${name}, kayıtlı stok ${qtyText(stock, unit)}`}
      submitLabel="Düzelt"
      fields={["stock"]}
      isDirty={there !== null || note !== ""}
      missing={there === null ? "Eldeki miktarı yazın." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        await write(
          "inventory.adjust",
          { material: id, stock: there, note },
          { done: "Stok düzeltildi." }
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field
              label="Eldeki miktar"
              isRequired
              error={problem("stock")}
              hint="Tartın ya da sayın, gerçek miktarı yazın. Aradaki fark hareketlere yazılır."
            >
              {(control) => (
                <QtyInput
                  {...control}
                  unit={unit}
                  value={there}
                  onChange={setThere}
                />
              )}
            </Field>
          </FormGridItem>
          <NoteField value={note} onChange={setNote} />
        </>
      )}
    </ActionDialog>
  );
};

const Movements = ({
  material,
  onChanged,
  unit,
}: {
  readonly material: string;
  readonly unit: string;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const run = useRun();
  const load = useLoad(
    () =>
      call<Page<StockMovement>>("inventory.movements", {
        material,
        limit: LIST_LIMIT,
      }),
    [material]
  );
  const takeBack = async (movement: string): Promise<void> => {
    await run(
      "inventory.entry.reverse",
      { movement },
      { done: "Hareket geri alındı." }
    );
    load.reload();
    onChanged();
  };
  return (
    <TableCard
      title="Stok hareketleri"
      toolbar={countText(load.data, "hareket")}
    >
      <DataTable<StockMovement>
        label="Stok hareketleri"
        rows={[...(load.data?.rows ?? [])]}
        getRowKey={({ id }) => id}
        emptyMessage="Henüz hareket yok."
        columns={[
          {
            key: "at",
            label: "Zaman",
            isAlwaysVisible: true,
            render: ({ at }) => formatDateTime(at),
          },
          {
            key: "label",
            label: "Hareket",
            isAlwaysVisible: true,
            render: ({ expiresOn, label, note }) => (
              <div className="restaurant-cell">
                <span>{label}</span>
                {(note !== "" || expiresOn !== null) && (
                  <span>
                    {[
                      note,
                      expiresOn === null
                        ? ""
                        : `Son kullanma ${formatDate(expiresOn)}`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                )}
              </div>
            ),
          },
          {
            key: "qty",
            label: "Miktar",
            isNumeric: true,
            isAlwaysVisible: true,
            render: ({ qty }) =>
              `${qty > 0 ? "+" : "−"}${qtyText(Math.abs(qty), unit)}`,
          },
          {
            key: "back",
            srLabel: "Geri al",
            align: "end",
            render: ({ canReverse, id, isReversed, label }) =>
              canReverse ? (
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  aria-label={`Geri al: ${label}`}
                  onClick={() => void takeBack(id)}
                >
                  Geri al
                </WriteButton>
              ) : isReversed ? (
                "Geri alındı"
              ) : null,
          },
        ]}
      />
    </TableCard>
  );
};

type Lot = MaterialDetail["lots"][number];

/** Bir malzeme: how much there is, what it costs, where it is used and what moved it. */
const MaterialPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const run = useRun();
  const [dialog, setDialog] = useState<
    Card | "adjust" | "remove" | "waste" | null
  >(null);
  const load = useLoad(async () => {
    const [card, detail] = await Promise.all([
      call<MaterialRow>("inventory.material:get", id),
      call<MaterialDetail>("inventory.detail", { material: id }),
    ]);
    return { card, detail };
  }, [id]);
  const back = {
    label: "Stok",
    onClick: () => navigation.navigate({ view: "stock" }),
  };
  if (load.data === null)
    return (
      <RecordPage
        testId="material"
        title="Malzeme"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const { card, detail } = load.data;
  const { isMade, lots, unit, usedIn } = detail;
  const state = STOCK_STATES.find(({ value }) => value === card.state);
  const editOf = (name: Card): ReactElement => (
    <WriteButton
      type="button"
      size={UISize.SMALL}
      variant={UIVariant.GHOST}
      aria-label={`Düzenle: ${CARDS[name].title}`}
      onClick={() => setDialog(name)}
    >
      Düzenle
    </WriteButton>
  );
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  const priceText = (price4: number): string =>
    `${moneyText(Math.round(price4 / 100))} / ${unit}`;
  return (
    <>
      <RecordPage
        testId="material"
        title={card.name}
        status={
          card.active
            ? { label: state?.label ?? "", tone: state?.tone ?? "neutral" }
            : { label: "Kullanımdan kalktı", tone: "neutral" }
        }
        meta={
          isMade
            ? `Maliyeti ${priceText(detail.cost)}`
            : `Stok ${qtyText(detail.stock, unit)} · Değeri ${moneyText(detail.value)}`
        }
        back={back}
        {...(isMade
          ? {}
          : {
              nextStep: {
                label: "Stok düzelt",
                isWrite: true,
                onClick: () => setDialog("adjust"),
              },
            })}
        secondaryActions={[
          ...(isMade
            ? []
            : [
                {
                  id: "waste",
                  label: "Fire yaz",
                  isWrite: true,
                  onSelect: () => setDialog("waste"),
                },
              ]),
          {
            id: "remove",
            label: "Sil",
            isWrite: true,
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <ContentCard title={CARDS.what.title} actions={editOf("what")}>
                  <FormGrid>
                    {isMade ? (
                      <Fact
                        span={12}
                        label="Nasıl tutulur"
                        value="İşletmede hazırlanır; kullanıldıkça reçetesindeki malzemeler stoktan düşer."
                      />
                    ) : (
                      <>
                        <Fact
                          label="Kritik seviye"
                          value={
                            detail.critical === null
                              ? null
                              : qtyText(detail.critical, unit)
                          }
                        />
                        <Fact
                          label="Son kullanma tarihi"
                          value={detail.expires ? "İzleniyor" : "İzlenmiyor"}
                        />
                        <Fact label="Barkod" value={card.barcode} />
                      </>
                    )}
                  </FormGrid>
                </ContentCard>
                {!isMade && (
                  <ContentCard
                    title={CARDS.buying.title}
                    actions={editOf("buying")}
                  >
                    <FormGrid>
                      <Fact
                        label="Alış fiyatı (KDV hariç)"
                        value={
                          (card.purchase_price ?? 0) === 0
                            ? null
                            : priceText(card.purchase_price ?? 0)
                        }
                      />
                      <Fact
                        label="Alış KDV oranı"
                        value={formatPercent(card.vat_rate / 100)}
                      />
                      <Fact
                        label="Alış birimleri"
                        value={detail.packs
                          .map(
                            ({ factor, name }) =>
                              `${name} (${qtyText(factor, unit)})`
                          )
                          .join(", ")}
                      />
                    </FormGrid>
                  </ContentCard>
                )}
                {lots.length > 0 && (
                  <TableCard title="Son kullanma tarihleri">
                    <DataTable<Lot>
                      label="Son kullanma tarihleri"
                      rows={[...lots]}
                      getRowKey={(lot) => String(lot.id)}
                      columns={[
                        {
                          key: "day",
                          label: "Son kullanma tarihi",
                          isAlwaysVisible: true,
                          render: ({ expiresOn }) =>
                            formatDate(expiresOn as string),
                        },
                        {
                          key: "qty",
                          label: "Miktar",
                          isNumeric: true,
                          isAlwaysVisible: true,
                          render: ({ qty }) => qtyText(qty, unit),
                        },
                        {
                          key: "state",
                          label: "Durum",
                          isAlwaysVisible: true,
                          render: ({ isExpired }) => (
                            <StatusBadge
                              tone={isExpired ? "danger" : "success"}
                            >
                              {isExpired ? "Tarihi geçti" : "Kullanılabilir"}
                            </StatusBadge>
                          ),
                        },
                      ]}
                    />
                  </TableCard>
                )}
                <TableCard title="Kullanıldığı yerler">
                  <DataTable<MaterialDetail["usedIn"][number]>
                    label="Kullanıldığı yerler"
                    rows={[...usedIn]}
                    getRowKey={(row) => row.id}
                    emptyMessage="Henüz bir reçetede yok."
                    columns={[
                      {
                        key: "name",
                        label: "Ürün",
                        isAlwaysVisible: true,
                        render: ({ id: used, isMaterial, name }) => (
                          <Reference
                            text={name}
                            onOpen={() =>
                              navigation.navigate(
                                isMaterial
                                  ? { view: "material", id: used }
                                  : { view: "product", id: used }
                              )
                            }
                          />
                        ),
                      },
                    ]}
                  />
                </TableCard>
              </>
            ),
          },
          isMade
            ? {
                id: "recipe",
                label: "Reçete",
                frame: "cards" as const,
                content: <RecipeTab product={id} onChanged={load.reload} />,
              }
            : {
                id: "movements",
                label: "Hareketler",
                frame: "cards" as const,
                content: (
                  <Movements
                    // A correction written from here is a movement too.
                    key={detail.stock / ONE}
                    material={id}
                    unit={unit}
                    onChanged={load.reload}
                  />
                ),
              },
        ]}
      />
      {(dialog === "what" || dialog === "buying") && (
        <ProgramRecordDialog
          record="material"
          title={CARDS[dialog].title}
          row={card}
          fields={CARDS[dialog].fields}
          onClose={close}
          onSaved={changed}
        />
      )}
      {dialog === "waste" && (
        <WasteDialog material={detail} onClose={close} onDone={load.reload} />
      )}
      {dialog === "adjust" && (
        <AdjustDialog material={detail} onClose={close} onDone={load.reload} />
      )}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${card.name} silinsin mi?`}
        description="Reçetede kullanılan malzeme silinmez. Artık almıyorsanız silmek yerine “Kullanımda” işaretini kaldırabilirsiniz."
        confirmLabel="Malzemeyi sil"
        onClose={close}
        onConfirm={async () => {
          const gone = await run(
            "inventory.material:remove",
            { id, version: card.version },
            { done: `${card.name} silindi.`, onUndone: () => undefined }
          );
          close();
          if (gone !== undefined) navigation.replace({ view: "stock" });
        }}
      />
    </>
  );
};

export { MaterialPage };
