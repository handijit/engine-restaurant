import {
  ListCount,
  ProgramRecordDialog,
  useEngine,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  PatternState,
  TableCard,
  useNavigation,
  WriteFormDialog,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import {
  COUNT_STATUSES,
  OUTPUT,
  PURCHASE_STATUSES,
  qtyText,
  STOCK_STATES,
} from "@handijitcom/engine-restaurant";
import type {
  CountRowView,
  GoodsRowView,
  PurchaseOrderRow,
  StockState,
  ToBuy,
} from "@handijitcom/engine-restaurant";
import {
  Checkbox,
  ChipGroup,
  DataTable,
  EmptyState,
  Field,
  formatDate,
  formatDateTime,
  FormGrid,
  FormGridItem,
  StatusBadge,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { moneyText, TabNote, useRun, useWrite } from "../kit";
import { PersonField } from "../parts/picker";
import type { Route, StockTab } from "../routes";
import { MATERIAL_FIELDS, QtyInput } from "../stock/fields";
import type { MaterialRow } from "../stock/fields";
import { PlaceField, PlacesPanel, usePlaces } from "../stock/places";
import type { Place } from "../stock/places";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";
import { readOnly, useRecordColumns } from "../parts/cells";

type States = Readonly<Record<StockState, number>>;
type Filter = {
  readonly states: readonly StockState[];
  /** Also those no longer in use. */
  readonly hasRetired: boolean;
};

const NO_FILTER: Filter = { states: [], hasRetired: false };

const StateBadge = ({
  active,
  state,
}: Pick<MaterialRow, "active" | "state">): ReactElement => {
  const { label, tone } = STOCK_STATES.find(
    ({ value }) => value === state
  ) as (typeof STOCK_STATES)[number];
  return active ? (
    <StatusBadge tone={tone}>{label}</StatusBadge>
  ) : (
    <StatusBadge tone="neutral">Kullanımdan kalktı</StatusBadge>
  );
};

const FilterDialog = ({
  filter,
  onApply,
  onClose,
}: {
  readonly filter: Filter;
  readonly onApply: (filter: Filter) => void;
  readonly onClose: () => void;
}): ReactElement => {
  const [asked, setAsked] = useState(filter);
  return (
    <WriteFormDialog
      isOpen
      isWrite={false}
      title="Malzemeleri süz"
      submitLabel="Uygula"
      onClose={onClose}
      onSubmit={() => {
        onApply(asked);
        onClose();
      }}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Durum">
            {(control) => (
              <ChipGroup<StockState>
                {...control}
                isMultiple
                label="Durum"
                options={STOCK_STATES.map(({ label, value }) => ({
                  value,
                  label,
                }))}
                value={[...asked.states]}
                onChange={(states) => setAsked({ ...asked, states })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Checkbox
            label="Kullanımdan kalkanları da göster"
            checked={asked.hasRetired}
            onChange={(event) =>
              setAsked({ ...asked, hasRetired: event.target.checked })
            }
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

const Materials = ({
  frame,
  states,
}: {
  readonly frame: Frame;
  readonly states: States | null;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const [filter, setFilter] = useState(NO_FILTER);
  const [dialog, setDialog] = useState<"filter" | "new" | null>(null);
  const list = useListed<MaterialRow>("inventory.material:list", {
    input: {
      filters: {
        ...(filter.hasRetired ? {} : { active: true }),
        ...(filter.states.length === 0 ? {} : { state: filter.states }),
      },
    },
    placeholder: "Malzeme adı ara",
  });
  const columns = useRecordColumns<MaterialRow>({
    record: "material",
    onOpen: ({ id }) => navigation.navigate({ view: "material", id }),
    onChanged: list.reload,
    columns: [
      {
        key: "name",
        isWrapped: true,
        label: "Malzeme",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "stock",
        readOnly: "computed",
        label: "Stok",
        isNumeric: true,
        isAlwaysVisible: true,
        render: ({ is_made, stock, unit }) =>
          is_made ? "–" : qtyText(stock, unit),
      },
      {
        key: "critical",
        label: "Kritik seviye",
        isNumeric: true,
        render: ({ critical, unit }) =>
          critical === null ? "–" : qtyText(critical, unit),
      },
      {
        key: "value",
        readOnly: "computed",
        label: "Değeri",
        isMoney: true,
        render: ({ is_made, value }) =>
          is_made || value === 0 ? "–" : moneyText(value),
      },
      {
        key: "state",
        readOnly: "computed",
        label: "Durum",
        isAlwaysVisible: true,
        render: ({ active, state }) => (
          <StateBadge active={active} state={state} />
        ),
      },
    ],
  });
  const add = {
    label: "Yeni malzeme",
    isWrite: true,
    onClick: () => setDialog("new"),
  };
  const expired = states?.expired ?? 0;
  return (
    <>
      <ListPage
        {...frame}
        {...list.page}
        primaryAction={add}
        onOpenFilter={() => setDialog("filter")}
        isFiltered={
          list.page.isFiltered === true ||
          filter.hasRetired ||
          filter.states.length > 0
        }
        onClearFilter={() => {
          setFilter(NO_FILTER);
          list.page.search.onChange("");
        }}
        empty={{
          title: "Henüz malzeme yok.",
          description:
            "Aldığınız malzemeleri ekleyin. Reçetelerde kullanınca her satışta stoktan düşerler.",
          action: add,
        }}
      >
        {expired > 0 && (
          <TabNote>
            {`${String(expired)} malzemenin son kullanma tarihi geçti.`}
          </TabNote>
        )}
        <DataTable<MaterialRow>
          label="Malzemeler"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "material", id })
          }
          columns={columns}
        />
      </ListPage>
      {dialog === "filter" && (
        <FilterDialog
          filter={filter}
          onApply={setFilter}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "new" && (
        <ProgramRecordDialog
          record="material"
          title="Yeni malzeme"
          fields={MATERIAL_FIELDS}
          onClose={() => setDialog(null)}
          onSaved={({ id }) => {
            // Closed first: the list stays open in its tab.
            setDialog(null);
            navigation.navigate({ view: "material", id });
          }}
        />
      )}
    </>
  );
};

/** Sipariş hazırla: the list as orders, a draft for each supplier. */
const OrderDialog = ({
  onClose,
  onDone,
  rows,
}: {
  readonly rows: readonly ToBuy[];
  readonly onClose: () => void;
  readonly onDone: (orders: readonly string[]) => void;
}): ReactElement => {
  const write = useWrite();
  const wanted = rows.filter(({ suggested }) => suggested > 0);
  const [parts, setParts] = useState<Readonly<Record<string, number | null>>>(
    Object.fromEntries(wanted.map(({ id, suggested }) => [id, suggested]))
  );
  const [isDirty, setDirty] = useState(false);
  const [other, setOther] = useState<string | null>(null);
  const asked = wanted.filter(({ id }) => (parts[id] ?? 0) > 0);
  const isUnknown = asked.some(({ supplierId }) => supplierId === null);
  return (
    <ActionDialog
      title="Sipariş hazırla"
      size="standard"
      description="Her tedarikçi için ayrı bir taslak hazırlanır. İstemediğiniz malzemenin miktarını silin."
      submitLabel="Taslakları hazırla"
      isDirty={isDirty}
      missing={
        asked.length === 0
          ? "Sipariş edilecek miktarı yazın."
          : isUnknown && other === null
            ? "Daha önce alınmamış malzemeler için tedarikçiyi seçin."
            : undefined
      }
      onClose={onClose}
      onSubmit={async () => {
        const { orders } = await write<{ orders: readonly string[] }>(
          "inventory.order.fromList",
          {
            rows: asked.map(({ id, supplierId }) => ({
              material: id,
              supplier: supplierId ?? other,
              qty: parts[id],
            })),
          },
          { done: "Sipariş taslakları hazırlandı." }
        );
        onDone(orders);
      }}
    >
      {() => (
        <>
          <FormGridItem span={12}>
            <ul className="restaurant-shares">
              {wanted.map(({ id, name, supplier, unit }) => (
                <li key={id}>
                  <span>{`${name}, ${supplier ?? "daha önce alınmadı"}`}</span>
                  <QtyInput
                    aria-label={`Sipariş: ${name}`}
                    className="restaurant-number"
                    unit={unit}
                    value={parts[id] ?? null}
                    onChange={(qty) => {
                      setDirty(true);
                      setParts({ ...parts, [id]: qty });
                    }}
                  />
                </li>
              ))}
            </ul>
          </FormGridItem>
          {isUnknown && (
            <FormGridItem span={12}>
              <PersonField
                isRequired
                kind="supplier"
                label="Daha önce alınmayanların tedarikçisi"
                value={other}
                onChange={(id) => {
                  setDirty(true);
                  setOther(id);
                }}
              />
            </FormGridItem>
          )}
        </>
      )}
    </ActionDialog>
  );
};

/** Alınacaklar: what ran low, from whom it came last and how much is used in a week. */
const Buying = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const load = useLoad(() => call<readonly ToBuy[]>("inventory.toBuy"), []);
  const [isOrdering, setOrdering] = useState(false);
  const rows = load.data ?? [];
  const hasWanted = rows.some(({ suggested }) => suggested > 0);
  const columns = useRecordColumns<ToBuy & { readonly is_made: false }>({
    record: "material",
    onOpen: ({ id }) => navigation.navigate({ view: "material", id }),
    onChanged: load.reload,
    columns: [
      {
        key: "name",
        isWrapped: true,
        label: "Malzeme",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "supplier",
        isWrapped: true,
        readOnly: "computed",
        label: "Son alınan yer",
        render: ({ supplier }) => supplier ?? "–",
      },
      {
        key: "stock",
        readOnly: "computed",
        label: "Stok",
        isNumeric: true,
        isAlwaysVisible: true,
        render: ({ stock, unit }) => qtyText(stock, unit),
      },
      {
        key: "critical",
        label: "Kritik seviye",
        isNumeric: true,
        render: ({ critical, unit }) => qtyText(critical, unit),
      },
      {
        key: "weekly",
        readOnly: "computed",
        label: "Son 7 günde kullanılan",
        isNumeric: true,
        render: ({ unit, weekly }) => qtyText(weekly, unit),
      },
      {
        key: "ordered",
        readOnly: "computed",
        label: "Siparişte",
        isNumeric: true,
        render: ({ ordered, unit }) =>
          ordered === 0 ? "–" : qtyText(ordered, unit),
      },
      {
        key: "suggested",
        readOnly: "computed",
        label: "Alınacak",
        isNumeric: true,
        isAlwaysVisible: true,
        render: ({ suggested, unit }) =>
          suggested === 0 ? "–" : <strong>{qtyText(suggested, unit)}</strong>,
      },
      {
        key: "amount",
        readOnly: "computed",
        label: "Yaklaşık tutar",
        isMoney: true,
        render: ({ amount }) => (amount === 0 ? "–" : moneyText(amount)),
      },
    ],
  });
  const panel = (
    <PatternState
      isLoading={load.data === null}
      error={load.error}
      onRetry={load.reload}
    >
      <TableCard
        title="Alınacaklar"
        toolbar={
          rows.length === 0 ? null : (
            <WriteButton
              isWrite={false}
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => print({ output: OUTPUT.toBuy, record: today() })}
            >
              Listeyi yazdır
            </WriteButton>
          )
        }
      >
        {rows.length === 0 ? (
          <EmptyState
            title="Alınacak malzeme yok."
            description="Stoğu kritik seviyesine inen malzemeler burada toplanır. Kritik seviyeyi malzemenin kartına yazın."
          />
        ) : (
          <DataTable<ToBuy & { readonly is_made: false }>
            label="Alınacaklar"
            // What is made here is not bought.
            rows={rows.map((row) => ({ ...row, is_made: false }))}
            getRowKey={({ id }) => id}
            columns={columns}
          />
        )}
      </TableCard>
    </PatternState>
  );
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={{
          label: hasWanted ? "Sipariş hazırla" : "Yeni sipariş",
          isWrite: true,
          isNew: true,
          onClick: () =>
            hasWanted
              ? setOrdering(true)
              : navigation.navigate({ view: "purchase-order-edit" }),
        }}
        panel={panel}
      />
      {isOrdering && (
        <OrderDialog
          rows={rows}
          onClose={() => setOrdering(false)}
          onDone={([first, ...others]) =>
            navigation.navigate(
              first !== undefined && others.length === 0
                ? { view: "purchase-order", id: first }
                : { view: "stock", tab: "orders" }
            )
          }
        />
      )}
    </>
  );
};

/** Siparişler: what is asked of the suppliers and how far it has come. */
const OrderList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const list = useListed<PurchaseOrderRow>("inventory.orders", {
    placeholder: "Tedarikçi ya da sipariş no ara",
  });
  const add = {
    label: "Yeni sipariş",
    isWrite: true,
    onClick: () => navigation.navigate({ view: "purchase-order-edit" }),
  };
  return (
    <ListPage
      {...frame}
      {...list.page}
      primaryAction={add}
      empty={{
        title: "Henüz sipariş yok.",
        description:
          "Alınacaklar’dan hazırlayın ya da kendiniz yazın; mal gelince siparişten mal kabul yaparsınız.",
        action: add,
      }}
    >
      <DataTable<PurchaseOrderRow>
        label="Siparişler"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) =>
          navigation.navigate({ view: "purchase-order", id })
        }
        columns={readOnly("page", [
          {
            key: "date",
            label: "Tarih",
            isAlwaysVisible: true,
            render: ({ date }) => formatDate(date),
          },
          {
            key: "supplier",
            isWrapped: true,
            label: "Tedarikçi",
            isAlwaysVisible: true,
            render: ({ supplier }) => supplier,
          },
          {
            key: "no",
            label: "Sipariş no",
            render: ({ number }) => number ?? "–",
          },
          {
            key: "work",
            isWrapped: true,
            label: "İstenen malzeme",
            render: ({ work }) => (work === "" ? "–" : work),
          },
          {
            key: "delivery",
            label: "Teslim tarihi",
            render: ({ deliveryDate }) =>
              deliveryDate === null ? "–" : formatDate(deliveryDate),
          },
          {
            key: "status",
            label: "Durum",
            isAlwaysVisible: true,
            render: ({ status }) => {
              const said = PURCHASE_STATUSES.find(
                ({ value }) => value === status
              );
              return (
                <StatusBadge tone={said?.tone ?? "neutral"}>
                  {said?.label}
                </StatusBadge>
              );
            },
          },
          {
            key: "total",
            label: "Tutar",
            isMoney: true,
            isAlwaysVisible: true,
            render: ({ total }) => (total === 0 ? "–" : moneyText(total)),
          },
        ])}
      />
    </ListPage>
  );
};

const GoodsList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const list = useListed<GoodsRowView>("inventory.goods", {
    placeholder: "Tedarikçi ya da belge no ara",
  });
  const add = {
    label: "Yeni mal kabul",
    isWrite: true,
    onClick: () => navigation.navigate({ view: "receive" }),
  };
  return (
    <ListPage
      {...frame}
      {...list.page}
      primaryAction={add}
      empty={{
        title: "Henüz mal kabul yok.",
        description:
          "Gelen malzemeleri fiyatıyla yazın; stok artar, tedarikçiye borcunuz oluşur.",
        action: add,
      }}
    >
      <DataTable<GoodsRowView>
        label="Mal kabuller"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) => navigation.navigate({ view: "goods", id })}
        columns={readOnly("final", [
          {
            key: "date",
            label: "Tarih",
            isAlwaysVisible: true,
            render: ({ date }) => formatDate(date),
          },
          {
            key: "supplier",
            isWrapped: true,
            label: "Tedarikçi",
            isAlwaysVisible: true,
            render: ({ supplier }) => supplier ?? "Tedarikçi yazılmadı",
          },
          {
            key: "no",
            label: "Belge no",
            render: ({ docNo }) => (docNo === "" ? "–" : docNo),
          },
          {
            key: "work",
            isWrapped: true,
            label: "Gelen malzeme",
            render: ({ work }) => (work === "" ? "–" : work),
          },
          {
            key: "kind",
            label: "Durum",
            render: ({ isReversed, kind }) => (
              <StatusBadge
                tone={
                  isReversed
                    ? "neutral"
                    : kind === "return"
                      ? "warning"
                      : "success"
                }
              >
                {isReversed
                  ? "Geri alındı"
                  : kind === "return"
                    ? "İade edildi"
                    : "Stoğa girdi"}
              </StatusBadge>
            ),
          },
          {
            key: "total",
            label: "Tutar",
            isMoney: true,
            isAlwaysVisible: true,
            render: ({ total }) => (total === 0 ? "–" : moneyText(total)),
          },
        ])}
      />
    </ListPage>
  );
};

const Counts = (): ReactElement => {
  const navigation = useNavigation<Route>();
  const load = useMoreList<CountRowView>("inventory.count.list", {});
  const rows = load.data?.rows ?? [];
  return (
    <PatternState
      isLoading={load.data === null}
      error={load.error}
      onRetry={load.reload}
    >
      <TableCard title="Sayımlar" footer={<ListCount list={load} />}>
        {rows.length === 0 ? (
          <EmptyState
            title="Henüz sayım yok."
            description="“Sayım başlat” deyin, raftakini tartıp ya da sayıp yazın. Fark reçetelere göre ne kadar eksik olduğunu gösterir."
          />
        ) : (
          <DataTable<CountRowView>
            label="Sayımlar"
            rows={[...rows]}
            getRowKey={({ id }) => id}
            onRowActivate={({ id }) =>
              navigation.navigate({ view: "count", id })
            }
            columns={readOnly("log", [
              {
                key: "at",
                label: "Başlangıç",
                isAlwaysVisible: true,
                render: ({ place, startedAt }) =>
                  [formatDateTime(startedAt), place].filter(Boolean).join(", "),
              },
              {
                key: "counted",
                label: "Sayılan malzeme",
                isNumeric: true,
                render: ({ counted }) => String(counted),
              },
              {
                key: "short",
                label: "Eksik çıkan",
                isMoney: true,
                isAlwaysVisible: true,
                render: ({ short }) =>
                  short === 0 ? "–" : moneyText(Math.abs(short)),
              },
              {
                key: "over",
                label: "Fazla çıkan",
                isMoney: true,
                render: ({ over }) => (over === 0 ? "–" : moneyText(over)),
              },
              {
                key: "status",
                label: "Durum",
                isAlwaysVisible: true,
                render: ({ status }) => {
                  const said = COUNT_STATUSES.find(
                    ({ value }) => value === status
                  );
                  return (
                    <StatusBadge tone={said?.tone ?? "neutral"}>
                      {said?.label}
                    </StatusBadge>
                  );
                },
              },
            ])}
          />
        )}
      </TableCard>
    </PatternState>
  );
};

/** Which depot is counted: each has a count of its own. */
const CountDialog = ({
  onClose,
  onStart,
  places,
  read,
}: {
  readonly places: readonly Place[];
  /** The depots may still be on their way. */
  readonly read: FormRead;
  readonly onStart: (warehouse: string | null) => void;
  readonly onClose: () => void;
}): ReactElement => {
  const [chosen, setPlace] = useState<string | null>(null);
  const place = chosen ?? places[0]?.id ?? null;
  return (
    <WriteFormDialog
      isOpen
      title="Sayım başlat"
      submitLabel="Sayımı başlat"
      reads={[read]}
      onClose={onClose}
      onSubmit={() => {
        onClose();
        onStart(place);
      }}
    >
      <FormGrid>
        <PlaceField
          label="Sayılacak depo"
          options={places.map(({ id, name }) => ({ id, label: name }))}
          value={place}
          onChange={setPlace}
        />
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Stok: what there is, what to buy, what came and what was counted. */
const StockPage: FC<{ readonly tab?: StockTab }> = ({ tab = "materials" }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const { run } = useRun();
  const { places, read } = usePlaces();
  const [isAsking, setAsking] = useState(false);
  const states = useLoad(() => call<States>("inventory.states"), [tab]);
  const low =
    states.data === null ? null : states.data.out + states.data.critical;
  const frame: Frame = {
    title: "Stok",
    testId: "stock",
    tabs: {
      activeId: tab,
      onChange: (id) =>
        navigation.replace({ view: "stock", tab: id as StockTab }),
      items: [
        { id: "materials", label: "Malzemeler" },
        { id: "buy", label: "Alınacaklar", count: low },
        { id: "orders", label: "Siparişler" },
        { id: "goods", label: "Mal kabul" },
        { id: "counts", label: "Sayım" },
        { id: "places", label: "Depolar" },
      ],
    },
  };
  const count = async (warehouse: string | null): Promise<void> => {
    const started = await run<{ id: string }>("inventory.count.start", {
      warehouse,
    });
    if (started !== undefined)
      navigation.navigate({ view: "count", id: started.id });
  };
  switch (tab) {
    case "materials":
      return <Materials frame={frame} states={states.data} />;
    case "buy":
      return <Buying frame={frame} />;
    case "orders":
      return <OrderList frame={frame} />;
    case "goods":
      return <GoodsList frame={frame} />;
    case "counts":
      return (
        <>
          <ListPage
            {...frame}
            primaryAction={{
              label: "Sayım başlat",
              isWrite: true,
              isNew: true,
              onClick: () =>
                // The depot is not guessed while they are read.
                places.length === 1 ? count(null) : setAsking(true),
            }}
            panel={<Counts />}
          />
          {isAsking && (
            <CountDialog
              places={places}
              read={read}
              onClose={() => setAsking(false)}
              onStart={(warehouse) => void count(warehouse)}
            />
          )}
        </>
      );
    case "places":
      return <ListPage {...frame} panel={<PlacesPanel />} />;
  }
};

export { StockPage };
