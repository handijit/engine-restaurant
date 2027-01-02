import {
  ListCount,
  ProgramRecordDialog,
  useEngine,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  WriteButton,
  useShellNavigate,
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
  FormGrid,
  FormGridItem,
  Input,
  Select,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { Fact, moneyText, useRun, useWrite } from "../kit";
import type { Route } from "../routes";
import { QtyInput } from "../stock/fields";
import type { MaterialRow } from "../stock/fields";
import { PlaceField } from "../stock/places";
import { RecipeTab } from "../stock/recipe-tab";
import { readOnly } from "../parts/cells";
import { OTHER, OtherDetails } from "../parts/vat";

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
      "warehouse",
      "barcode",
      "active",
    ],
  },
  buying: {
    title: "Alış bilgileri",
    fields: ["packs", "purchase_price"],
  },
  other: OTHER,
} as const;
type Card = keyof typeof CARDS;

type DialogProps = {
  readonly material: MaterialDetail;
  readonly onDone: () => void;
  readonly onClose: () => void;
};

/** The depots of a material, each with what stands there. */
const placeOptions = ({ places, unit }: MaterialDetail) =>
  places.map(({ id, name, qty }) => ({
    id,
    label: `${name}, ${qtyText(qty, unit)}`,
  }));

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
  material,
  onClose,
  onDone,
}: DialogProps): ReactElement => {
  const { id, lots: all, name, places, stock, unit } = material;
  const { call } = useEngine();
  const write = useWrite();
  const reasons = useLoad(
    () => call<readonly { id: string; name: string }[]>("inventory.reasons"),
    []
  );
  const [qty, setQty] = useState<number | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  // What is out of date is what is thrown away most.
  const [place, setPlace] = useState(all[0]?.placeId ?? places[0]?.id ?? null);
  const [picked, setLot] = useState(all[0]?.id ?? null);
  const lots = all.filter(({ placeId }) => placeId === place);
  const lot = lots.some((one) => one.id === picked)
    ? picked
    : (lots[0]?.id ?? null);
  const [note, setNote] = useState("");
  return (
    <ActionDialog
      title="Fire yaz"
      description={`${name}, stokta ${qtyText(stock, unit)}`}
      submitLabel="Fireyi yaz"
      reads={[reasons]}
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
          { material: id, qty, reason, lot, warehouse: place, note },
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
          <PlaceField
            label="Hangi depodan"
            options={placeOptions(material)}
            value={place}
            onChange={setPlace}
          />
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
  material,
  onClose,
  onDone,
}: DialogProps): ReactElement => {
  const { id, name, places, stock, unit } = material;
  const write = useWrite();
  const [place, setPlace] = useState(places[0]?.id ?? null);
  const held = places.find((one) => one.id === place)?.qty ?? stock;
  const [there, setThere] = useState<number | null>(null);
  const [note, setNote] = useState("");
  return (
    <ActionDialog
      title="Stok düzelt"
      description={`${name}, kayıtlı stok ${qtyText(held, unit)}`}
      submitLabel="Düzelt"
      fields={["stock"]}
      isDirty={there !== null || note !== ""}
      missing={there === null ? "Eldeki miktarı yazın." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        await write(
          "inventory.adjust",
          { material: id, stock: there, warehouse: place, note },
          { done: "Stok düzeltildi." }
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <PlaceField
            label="Hangi depoda"
            options={placeOptions(material)}
            value={place}
            onChange={setPlace}
          />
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

/** Depolar arası aktar: a quantity carried from one depot to another. */
const TransferDialog = ({
  material,
  onClose,
  onDone,
}: DialogProps): ReactElement => {
  const { id, name, places, unit } = material;
  const write = useWrite();
  const full = places.toSorted((one, other) => other.qty - one.qty);
  const [from, setFrom] = useState(full[0]?.id ?? "");
  const [asked, setTo] = useState<string | null>(null);
  const targets = places.filter((one) => one.id !== from);
  const to = targets.some((one) => one.id === asked)
    ? asked
    : (targets[0]?.id ?? null);
  const [qty, setQty] = useState<number | null>(null);
  const [note, setNote] = useState("");
  return (
    <ActionDialog
      title="Depolar arası aktar"
      description={name}
      submitLabel="Aktar"
      fields={["qty", "from", "to"]}
      isDirty={qty !== null || note !== ""}
      missing={(qty ?? 0) === 0 ? "Aktarılan miktarı yazın." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        await write(
          "inventory.transfer",
          { material: id, from, to, qty, note },
          { done: "Malzeme aktarıldı." }
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <PlaceField
            label="Nereden"
            options={placeOptions(material)}
            value={from}
            onChange={setFrom}
            error={problem("from")}
          />
          <FormGridItem span={12}>
            <Field label="Nereye" isRequired error={problem("to")}>
              {(control) => (
                <Select
                  {...control}
                  label="Nereye"
                  options={targets.map((one) => ({
                    value: one.id,
                    label: one.name,
                  }))}
                  value={to ?? ""}
                  onChange={setTo}
                />
              )}
            </Field>
          </FormGridItem>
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
          <NoteField value={note} onChange={setNote} />
        </>
      )}
    </ActionDialog>
  );
};

/** "Geri al" of one movement. */
const TakeBackButton = ({
  movement: { id, label },
  onDone,
}: {
  readonly movement: StockMovement;
  readonly onDone: () => void;
}): ReactElement => {
  const { isBusy, run } = useRun();
  return (
    <WriteButton
      type="button"
      size={UISize.SMALL}
      variant={UIVariant.GHOST}
      isLoading={isBusy}
      aria-label={`Geri al: ${label}`}
      onClick={() => {
        void run(
          "inventory.entry.reverse",
          { movement: id },
          { done: "Hareket geri alındı." }
        ).then(onDone);
      }}
    >
      Geri al
    </WriteButton>
  );
};

const Movements = ({
  hasPlaces,
  material,
  onChanged,
  unit,
}: {
  readonly material: string;
  readonly unit: string;
  readonly hasPlaces: boolean;
  readonly onChanged: () => void;
}): ReactElement => {
  const load = useMoreList<StockMovement>("inventory.movements", { material });
  const refresh = (): void => {
    load.reload();
    onChanged();
  };
  return (
    <TableCard title="Stok hareketleri" footer={<ListCount list={load} />}>
      <DataTable<StockMovement>
        label="Stok hareketleri"
        rows={[...(load.data?.rows ?? [])]}
        getRowKey={({ id }) => id}
        emptyMessage="Henüz hareket yok."
        columns={readOnly("log", [
          {
            key: "at",
            label: "Zaman",
            isAlwaysVisible: true,
            render: ({ at }) => formatDateTime(at),
          },
          {
            key: "label",
            isWrapped: true,
            label: "Hareket",
            isAlwaysVisible: true,
            render: ({ expiresOn, label, note, place }) => (
              <div className="restaurant-cell">
                <span>{label}</span>
                {(note !== "" || expiresOn !== null || hasPlaces) && (
                  <span>
                    {[
                      hasPlaces ? place : "",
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
            render: (movement) =>
              movement.canReverse ? (
                <TakeBackButton movement={movement} onDone={refresh} />
              ) : movement.isReversed ? (
                "Geri alındı"
              ) : null,
          },
        ])}
      />
    </TableCard>
  );
};

type Lot = MaterialDetail["lots"][number];

/** Bir malzeme: how much there is, what it costs, where it is used and what moved it. */
const MaterialPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const openAgain = useShellNavigate<Route>();
  const { run } = useRun();
  const [dialog, setDialog] = useState<
    Card | "adjust" | "remove" | "transfer" | "waste" | null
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
  const { isMade, lots, places, unit, usedIn } = detail;
  const hasPlaces = places.length > 1;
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
          ...(hasPlaces
            ? [
                {
                  id: "transfer",
                  label: "Depolar arası aktar",
                  isWrite: true,
                  onSelect: () => setDialog("transfer"),
                },
              ]
            : []),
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
                        label="Alış birimleri"
                        value={detail.packs
                          .map(
                            ({ factor, name }) =>
                              `${name} (${qtyText(factor, unit)})`
                          )
                          .join(", ")}
                      />
                    </FormGrid>
                    <OtherDetails
                      vat={card.vat}
                      onEdit={() => setDialog("other")}
                    />
                  </ContentCard>
                )}
                {hasPlaces && (
                  <TableCard title="Depolar">
                    <DataTable<MaterialDetail["places"][number]>
                      label="Depolar"
                      rows={[...places]}
                      getRowKey={(place) => place.id}
                      columns={readOnly("computed", [
                        {
                          key: "name",
                          isWrapped: true,
                          label: "Depo",
                          isAlwaysVisible: true,
                          render: ({ name }) => name,
                        },
                        {
                          key: "qty",
                          label: "Miktar",
                          isNumeric: true,
                          isAlwaysVisible: true,
                          render: ({ qty }) => qtyText(qty, unit),
                        },
                      ])}
                    />
                  </TableCard>
                )}
                {lots.length > 0 && (
                  <TableCard title="Son kullanma tarihleri">
                    <DataTable<Lot>
                      label="Son kullanma tarihleri"
                      rows={[...lots]}
                      getRowKey={(lot) => `${lot.id}:${lot.placeId}`}
                      columns={readOnly("computed", [
                        {
                          key: "day",
                          label: "Son kullanma tarihi",
                          isAlwaysVisible: true,
                          render: ({ expiresOn, place }) =>
                            [
                              formatDate(expiresOn as string),
                              hasPlaces ? place : "",
                            ]
                              .filter(Boolean)
                              .join(", "),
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
                      ])}
                    />
                  </TableCard>
                )}
                <TableCard title="Kullanıldığı yerler">
                  <DataTable<MaterialDetail["usedIn"][number]>
                    label="Kullanıldığı yerler"
                    rows={[...usedIn]}
                    getRowKey={(row) => row.id}
                    emptyMessage="Henüz bir reçetede yok."
                    columns={readOnly("computed", [
                      {
                        key: "name",
                        isWrapped: true,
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
                    ])}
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
                    key={places.map(({ qty }) => qty / ONE).join()}
                    material={id}
                    unit={unit}
                    hasPlaces={hasPlaces}
                    onChanged={load.reload}
                  />
                ),
              },
        ]}
      />
      {(dialog === "what" || dialog === "buying" || dialog === "other") && (
        <ProgramRecordDialog
          record="material"
          title={CARDS[dialog].title}
          row={card}
          fields={CARDS[dialog].fields.filter(
            (field) => field !== "warehouse" || hasPlaces
          )}
          onClose={close}
          onSaved={changed}
        />
      )}
      {dialog === "waste" && (
        <WasteDialog material={detail} onClose={close} onDone={load.reload} />
      )}
      {dialog === "transfer" && (
        <TransferDialog
          material={detail}
          onClose={close}
          onDone={load.reload}
        />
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
            {
              done: `${card.name} silindi.`,
              onUndone: () => openAgain({ view: "material", id }),
            }
          );
          close();
          if (gone !== undefined) navigation.replace({ view: "stock" });
        }}
      />
    </>
  );
};

export { MaterialPage };
