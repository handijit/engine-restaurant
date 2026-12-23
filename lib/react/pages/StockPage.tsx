import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  PatternState,
  Reference,
  TableCard,
  useNavigation,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import {
  COUNT_STATUSES,
  OUTPUT,
  qtyText,
  STOCK_STATES,
} from "@handijitcom/engine-restaurant";
import type {
  CountRowView,
  GoodsRowView,
  StockState,
  ToBuy,
} from "@handijitcom/engine-restaurant";
import {
  Button,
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

import { countText, LIST_LIMIT, moneyText, useRun } from "../kit";
import type { Page } from "../kit";
import type { Route, StockTab } from "../routes";
import { MATERIAL_FIELDS } from "../stock/fields";
import type { MaterialRow } from "../stock/fields";
import { PlaceField, PlacesPanel, usePlaces } from "../stock/places";
import type { Place } from "../stock/places";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";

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
    noun: "malzeme",
    placeholder: "Malzeme adı ara",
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
        {...(expired === 0
          ? {}
          : {
              subtitle: `${String(expired)} malzemenin son kullanma tarihi geçti.`,
            })}
        primaryAction={add}
        onOpenFilter={() => setDialog("filter")}
        isFiltered={list.page.isFiltered === true || filter !== NO_FILTER}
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
        <DataTable<MaterialRow>
          label="Malzemeler"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "material", id })
          }
          columns={[
            {
              key: "name",
              label: "Malzeme",
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            {
              key: "stock",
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
              label: "Değeri",
              isMoney: true,
              render: ({ is_made, value }) =>
                is_made ? "–" : moneyText(value),
            },
            {
              key: "state",
              label: "Durum",
              isAlwaysVisible: true,
              render: (row) => <StateBadge {...row} />,
            },
          ]}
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
          onSaved={({ id }) => navigation.navigate({ view: "material", id })}
        />
      )}
    </>
  );
};

/** Alınacaklar: what ran low, from whom it came last and how much is used in a week. */
const Buying = (): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const load = useLoad(() => call<readonly ToBuy[]>("inventory.toBuy"), []);
  const rows = load.data ?? [];
  return (
    <PatternState
      isLoading={load.data === null}
      error={load.error}
      onRetry={load.reload}
    >
      <TableCard
        title="Alınacaklar"
        toolbar={
          rows.length === 0 ? null : (
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() =>
                void print({ output: OUTPUT.toBuy, record: today() })
              }
            >
              Listeyi yazdır
            </Button>
          )
        }
      >
        {rows.length === 0 ? (
          <EmptyState
            title="Alınacak malzeme yok."
            description="Stoğu kritik seviyesine inen malzemeler burada toplanır. Kritik seviyeyi malzemenin kartına yazın."
          />
        ) : (
          <DataTable<ToBuy>
            label="Alınacaklar"
            rows={[...rows]}
            getRowKey={({ id }) => id}
            columns={[
              {
                key: "name",
                label: "Malzeme",
                isAlwaysVisible: true,
                render: ({ id, name }) => (
                  <Reference
                    text={name}
                    onOpen={() => navigation.navigate({ view: "material", id })}
                  />
                ),
              },
              {
                key: "supplier",
                label: "Son alınan yer",
                render: ({ supplier }) => supplier ?? "–",
              },
              {
                key: "stock",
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
                label: "Son 7 günde kullanılan",
                isNumeric: true,
                render: ({ unit, weekly }) => qtyText(weekly, unit),
              },
              {
                key: "suggested",
                label: "Alınacak",
                isNumeric: true,
                isAlwaysVisible: true,
                render: ({ suggested, unit }) => (
                  <strong>{qtyText(suggested, unit)}</strong>
                ),
              },
              {
                key: "amount",
                label: "Yaklaşık tutar",
                isMoney: true,
                render: ({ amount }) =>
                  amount === 0 ? "–" : moneyText(amount),
              },
            ]}
          />
        )}
      </TableCard>
    </PatternState>
  );
};

const GoodsList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const list = useListed<GoodsRowView>("inventory.goods", {
    noun: "kayıt",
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
        columns={[
          {
            key: "date",
            label: "Tarih",
            isAlwaysVisible: true,
            render: ({ date }) => formatDate(date),
          },
          {
            key: "supplier",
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
            key: "lines",
            label: "Malzeme",
            isNumeric: true,
            render: ({ lines }) => String(lines),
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
            render: ({ total }) => moneyText(total),
          },
        ]}
      />
    </ListPage>
  );
};

const Counts = (): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const load = useLoad(
    () =>
      call<Page<CountRowView>>("inventory.count.list", { limit: LIST_LIMIT }),
    []
  );
  const rows = load.data?.rows ?? [];
  return (
    <PatternState
      isLoading={load.data === null}
      error={load.error}
      onRetry={load.reload}
    >
      <TableCard title="Sayımlar" toolbar={countText(load.data, "sayım")}>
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
            columns={[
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
                render: ({ short }) => moneyText(Math.abs(short)),
              },
              {
                key: "over",
                label: "Fazla çıkan",
                isMoney: true,
                render: ({ over }) => moneyText(over),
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
            ]}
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
}: {
  readonly places: readonly Place[];
  readonly onStart: (warehouse: string | null) => void;
  readonly onClose: () => void;
}): ReactElement => {
  const [place, setPlace] = useState(places[0]?.id ?? null);
  return (
    <WriteFormDialog
      isOpen
      title="Sayım başlat"
      submitLabel="Sayımı başlat"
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
  const run = useRun();
  const places = usePlaces();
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
        { id: "goods", label: "Mal kabul" },
        { id: "counts", label: "Sayım" },
        { id: "places", label: "Depolar" },
      ],
    },
  };
  const count = (warehouse: string | null): void => {
    void run<{ id: string }>("inventory.count.start", { warehouse }).then(
      (started) => {
        if (started !== undefined)
          navigation.navigate({ view: "count", id: started.id });
      }
    );
  };
  switch (tab) {
    case "materials":
      return <Materials frame={frame} states={states.data} />;
    case "buy":
      return (
        <ListPage
          {...frame}
          primaryAction={{
            label: "Yeni mal kabul",
            isWrite: true,
            onClick: () => navigation.navigate({ view: "receive" }),
          }}
          panel={<Buying />}
        />
      );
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
              onClick: () =>
                places.length > 1 ? setAsking(true) : count(null),
            }}
            panel={<Counts />}
          />
          {isAsking && (
            <CountDialog
              places={places}
              onClose={() => setAsking(false)}
              onStart={count}
            />
          )}
        </>
      );
    case "places":
      return <ListPage {...frame} panel={<PlacesPanel />} />;
  }
};

export { StockPage };
