import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
  useNumberSettings,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  PatternState,
  RulesPanel,
  useNavigation,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { SETTING, TABLE_SHAPES } from "@handijitcom/engine-restaurant";
import type {
  FloorPlan as Plan,
  PlanTable,
  TableShape,
} from "@handijitcom/engine-restaurant";
import {
  Button,
  ChipGroup,
  EmptyState,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  ScaledInput,
  Select,
  Text,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { minutesText, moneyText, useRun } from "../kit";
import { FloorPlan } from "../parts/floor-plan";
import { RemoveButton } from "../parts/remove-button";
import { TableCodesDialog } from "../parts/table-codes";
import type { Route } from "../routes";
import { useRepeat } from "../use-repeat";

/** The tabs after the halls: where the tables stand, and when one is open too long. */
const LAYOUT = "layout";
const RULES = "rules";
/** How often the tables are read again: the kitchen marks dishes ready meanwhile. */
const EVERY_SECONDS = 20;

type Hall = Plan["halls"][number];
type Dialog =
  | { readonly kind: "hall"; readonly row: Hall | null }
  | { readonly kind: "table"; readonly row: PlanTable | null }
  | { readonly kind: "many"; readonly hall: Hall }
  | { readonly kind: "codes"; readonly hall: Hall };

const FIRST_TABLES = {
  prefix: "Masa",
  first: 1 as number | null,
  count: 10 as number | null,
  capacity: 4 as number | null,
  shape: "square" as TableShape,
};

/** Toplu masa ekle: "Masa 1" to "Masa 20" at once. */
const ManyTablesDialog = ({
  hall,
  onClose,
  onDone,
}: {
  readonly hall: Hall;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { run } = useRun();
  const [form, setForm] = useState(FIRST_TABLES);
  const [isTried, setTried] = useState(false);
  const { capacity, count, first, prefix, shape } = form;
  const isWhole =
    prefix.trim() !== "" &&
    first !== null &&
    count !== null &&
    count >= 1 &&
    count <= 100 &&
    capacity !== null &&
    capacity >= 1;
  const change = (values: Partial<typeof FIRST_TABLES>): void =>
    setForm({ ...form, ...values });
  return (
    <WriteFormDialog
      isOpen
      title="Toplu masa ekle"
      description={hall.name}
      submitLabel="Masaları ekle"
      isDirty={form !== FIRST_TABLES}
      error={
        isTried && !isWhole
          ? "Adın başını, ilk numarayı, kişi sayısını ve 1–100 arası masa sayısını yazın."
          : null
      }
      footerNote={
        isWhole
          ? `${prefix.trim()} ${String(first)} – ${prefix.trim()} ${String(first + count - 1)}`
          : "En çok 100 masa birden eklenir."
      }
      onClose={onClose}
      onSubmit={async () => {
        setTried(true);
        if (!isWhole) return;
        const added = await run(
          "floor.table.add-many",
          { ...form, prefix: prefix.trim(), hall: hall.id },
          { done: `${String(count)} masa eklendi.`, onUndone: onDone }
        );
        if (added !== undefined) onDone();
      }}
    >
      <FormGrid>
        <FormGridItem span={6}>
          <Field label="Adın başı" isRequired>
            {(control) => (
              <Input
                {...control}
                value={prefix}
                maxLength={12}
                onChange={(event) => change({ prefix: event.target.value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="İlk numara" isRequired>
            {(control) => (
              <ScaledInput
                {...control}
                scaleDigits={0}
                value={first}
                onChange={(value) => change({ first: value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={4}>
          <Field label="Kaç masa" isRequired>
            {(control) => (
              <ScaledInput
                {...control}
                scaleDigits={0}
                value={count}
                onChange={(value) => change({ count: value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={4}>
          <Field label="Kişi" isRequired>
            {(control) => (
              <ScaledInput
                {...control}
                scaleDigits={0}
                value={capacity}
                onChange={(value) => change({ capacity: value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={4}>
          <Field label="Şekil">
            {(control) => (
              <Select
                {...control}
                label="Şekil"
                value={shape}
                options={[...TABLE_SHAPES]}
                onChange={(value) => change({ shape: value })}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Takes a hall or a table off the plan, or puts one back. */
const UseButton = ({
  channel,
  isRetired = false,
  onChanged,
  place: { id, name },
}: {
  readonly channel: "floor.hall.use" | "floor.table.use";
  readonly place: { readonly id: string; readonly name: string };
  readonly isRetired?: boolean;
  readonly onChanged: () => void;
}): ReactElement => {
  const { isBusy, run } = useRun();
  const label = isRetired ? "Kullanıma al" : "Kullanımdan kaldır";
  return (
    <WriteButton
      type="button"
      size={UISize.SMALL}
      variant={UIVariant.GHOST}
      isLoading={isBusy}
      aria-label={`${label}: ${name}`}
      onClick={() => {
        void run(
          channel,
          { id, active: isRetired },
          {
            done: `${name} ${isRetired ? "kullanıma alındı" : "kullanımdan kaldırıldı"}.`,
            onUndone: onChanged,
          }
        ).then(onChanged);
      }}
    >
      {label}
    </WriteButton>
  );
};

/** Kullanım dışı: what left the plan, kept for the old orders and reports. */
const Retired = ({
  onChanged,
  retired: { halls, tables },
}: {
  readonly retired: Plan["retired"];
  readonly onChanged: () => void;
}): ReactElement | null =>
  halls.length + tables.length === 0 ? null : (
    <ContentCard title="Kullanım dışı">
      <Text>
        Yeni sipariş ve rezervasyon almazlar; eski sipariş ve raporlarda adları
        durur.
      </Text>
      {[
        ...halls.map((place) => ({
          channel: "floor.hall.use" as const,
          place,
        })),
        ...tables.map((place) => ({
          channel: "floor.table.use" as const,
          place,
        })),
      ].map(({ channel, place }) => (
        <div key={place.id} className="restaurant-actions">
          <Text>{place.name}</Text>
          <UseButton
            isRetired
            channel={channel}
            place={place}
            onChanged={onChanged}
          />
        </div>
      ))}
    </ContentCard>
  );

/** Salon düzeni: a table is chosen, then the empty square it goes to. */
const Layout = ({
  plan,
  onChanged,
  onDialog,
}: {
  readonly plan: Plan;
  readonly onChanged: () => void;
  readonly onDialog: (dialog: Dialog) => void;
}): ReactElement => {
  const { call } = useEngine();
  const { run } = useRun();
  const [hallId, setHallId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const hall =
    plan.halls.find(({ id }) => id === hallId) ?? (plan.halls[0] as Hall);
  const tables = plan.tables.filter((table) => table.hallId === hall.id);
  const table = tables.find(({ id }) => id === selected);
  const editHall = async (): Promise<void> =>
    onDialog({ kind: "hall", row: await call("floor.hall:get", hall.id) });
  const editTable = async (id: string): Promise<void> =>
    onDialog({ kind: "table", row: await call("floor.table:get", id) });
  return (
    <ContentCard
      title="Salon düzeni"
      actions={
        <div className="restaurant-actions">
          <WriteButton
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.SECONDARY}
            onClick={() => onDialog({ kind: "many", hall })}
          >
            Toplu masa ekle
          </WriteButton>
          <WriteButton
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.SECONDARY}
            onClick={() => onDialog({ kind: "hall", row: null })}
          >
            Yeni salon
          </WriteButton>
        </div>
      }
    >
      <div className="restaurant-actions">
        <ChipGroup
          label="Salon"
          options={plan.halls.map(({ id, name }) => ({
            value: id,
            label: name,
          }))}
          value={hall.id}
          onChange={(value) => {
            setSelected(null);
            if (value !== null) setHallId(value);
          }}
        />
        <WriteButton
          type="button"
          size={UISize.SMALL}
          variant={UIVariant.GHOST}
          onClick={() => void editHall()}
        >
          Salonu düzenle
        </WriteButton>
        <UseButton
          channel="floor.hall.use"
          place={hall}
          onChanged={onChanged}
        />
        {tables.length > 0 && (
          <Button
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.GHOST}
            onClick={() => onDialog({ kind: "codes", hall })}
          >
            Masa karekodları
          </Button>
        )}
        {tables.length === 0 && (
          <RemoveButton
            channel="floor.hall"
            row={hall}
            name={hall.name}
            onChanged={onChanged}
          />
        )}
      </div>
      <div className="restaurant-actions">
        {table === undefined ? (
          <Text>
            {tables.length === 0
              ? "Bu salonda henüz masa yok."
              : "Yerini değiştirmek ya da düzenlemek için bir masa seçin."}
          </Text>
        ) : (
          <>
            <Text>{`${table.name} seçildi. Taşımak için boş bir yere tıklayın.`}</Text>
            <WriteButton
              type="button"
              size={UISize.SMALL}
              variant={UIVariant.GHOST}
              onClick={() => void editTable(table.id)}
            >
              Masayı düzenle
            </WriteButton>
            <UseButton
              channel="floor.table.use"
              place={table}
              onChanged={onChanged}
            />
            <RemoveButton
              channel="floor.table"
              row={table}
              name={table.name}
              onChanged={onChanged}
            />
          </>
        )}
      </div>
      <FloorPlan
        label={hall.name}
        columns={plan.columns}
        tables={tables}
        selected={selected}
        onTable={({ id }) => setSelected(id === selected ? null : id)}
        {...(table === undefined
          ? {}
          : {
              onSquare: (square) => {
                void run(
                  "floor.layout.save",
                  { hall: hall.id, places: [{ id: table.id, ...square }] },
                  { done: `${table.name} taşındı.`, onUndone: onChanged }
                ).then(onChanged);
              },
            })}
      />
    </ContentCard>
  );
};

/** The colour of a table, the most pressing first. */
const toneOf = ({ order }: PlanTable): StatusTone =>
  order === null
    ? "neutral"
    : order.isLong
      ? "danger"
      : order.status === "bill_requested"
        ? "warning"
        : order.hasReady
          ? "success"
          : "info";

/** What stands under a table's name: how many it seats, or what is open on it. */
const detailOf = ({ capacity, order, reserved }: PlanTable): ReactElement =>
  order === null ? (
    reserved === null ? (
      <>{`${String(capacity)} kişi`}</>
    ) : (
      <>
        {`Rezerve ${reserved.at}`}
        <br />
        {`${reserved.name}, ${String(reserved.guests)} kişi`}
      </>
    )
  ) : (
    <>
      {moneyText(order.total)}
      <br />
      {order.status === "bill_requested"
        ? "Hesap istendi"
        : order.hasReady
          ? "Siparişi hazır"
          : reserved === null
            ? minutesText(order.minutes)
            : `Rezerve ${reserved.at}`}
    </>
  );

/** What the colours say, under the plan. */
const LEGEND = [
  { tone: "neutral", label: "Boş" },
  { tone: "info", label: "Dolu" },
  { tone: "success", label: "Siparişi hazır" },
  { tone: "warning", label: "Hesap istendi" },
  { tone: "danger", label: "Uzun süredir açık" },
] as const;

const Rules = (): ReactElement => {
  const open = useNumberSettings([
    {
      key: SETTING.longOpen,
      label: "Uzun süredir açık sayılır (dakika)",
      hint: "Bu süreyi geçen masa kırmızı görünür.",
      min: 15,
      max: 1_440,
      refusal: "15 ile 1.440 dakika arasında yazın.",
    },
  ]);
  return (
    <RulesPanel sections={[{ id: "open", label: "Masa süresi", ...open }]} />
  );
};

/** Masalar: a tab a hall with its tables as they stand, then where they stand. */
const TablesPage: FC<{ readonly tab?: string }> = ({ tab }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useLoad(() => call<Plan>("floor.plan"), []);
  useRepeat(EVERY_SECONDS, load.reload);
  const plan = load.data;
  const halls = plan?.halls ?? [];
  const isLayout = tab === LAYOUT;
  const hall = halls.find(({ id }) => id === tab) ?? halls[0];
  const tables = (plan?.tables ?? []).filter(
    ({ hallId }) => hallId === hall?.id
  );
  const done = (): void => {
    setDialog(null);
    load.reload();
  };
  const go = (id: string): void =>
    navigation.replace({ view: "tables", tab: id });
  return (
    <>
      <ListPage
        title="Masalar"
        testId="tables"
        {...(hall === undefined
          ? {}
          : {
              primaryAction: {
                label: "Yeni masa",
                onClick: () => setDialog({ kind: "table", row: null }),
              },
              tabs: {
                activeId: isLayout || tab === RULES ? tab : hall.id,
                onChange: go,
                items: [
                  ...halls.map(({ id, name }) => ({
                    id,
                    label: name,
                    count: (plan as Plan).tables.filter(
                      ({ hallId }) => hallId === id
                    ).length,
                  })),
                  { id: LAYOUT, label: "Salon düzeni" },
                  { id: RULES, label: "Kurallar" },
                ],
              },
            })}
        panel={
          <PatternState
            isLoading={plan === null}
            error={load.error}
            onRetry={load.reload}
          >
            {plan === null ? null : hall === undefined ? (
              <>
                <EmptyState
                  title="Henüz salon yok."
                  description="Önce salonu ekleyin (iç salon, bahçe, teras), sonra masalarını yerleştirin."
                  action={
                    <WriteButton
                      type="button"
                      variant={UIVariant.PRIMARY}
                      onClick={() => setDialog({ kind: "hall", row: null })}
                    >
                      Yeni salon
                    </WriteButton>
                  }
                />
                <Retired retired={plan.retired} onChanged={load.reload} />
              </>
            ) : isLayout ? (
              <>
                <Layout
                  plan={plan}
                  onChanged={load.reload}
                  onDialog={setDialog}
                />
                <Retired retired={plan.retired} onChanged={load.reload} />
              </>
            ) : tab === RULES ? (
              <Rules />
            ) : tables.length === 0 ? (
              <EmptyState
                title="Bu salonda henüz masa yok."
                description="Masaları tek tek ya da topluca ekleyin; yerlerini Salon düzeni sekmesinde değiştirirsiniz."
                action={
                  <WriteButton
                    type="button"
                    variant={UIVariant.SECONDARY}
                    onClick={() => setDialog({ kind: "many", hall })}
                  >
                    Toplu masa ekle
                  </WriteButton>
                }
              />
            ) : (
              <ContentCard>
                <FloorPlan
                  label={hall.name}
                  columns={plan.columns}
                  tables={tables}
                  toneOf={toneOf}
                  detail={detailOf}
                  onTable={({ id }) =>
                    navigation.navigate({ view: "table", id })
                  }
                />
                <ul className="restaurant-legend">
                  {LEGEND.map(({ label, tone }) => (
                    <li key={tone} data-tone={tone}>
                      {label}
                    </li>
                  ))}
                </ul>
              </ContentCard>
            )}
          </PatternState>
        }
      />
      {dialog?.kind === "hall" && (
        <ProgramRecordDialog
          record="hall"
          title={dialog.row === null ? "Yeni salon" : "Salonu düzenle"}
          row={dialog.row}
          fields={["name", "sort", ...(dialog.row === null ? [] : ["active"])]}
          onClose={() => setDialog(null)}
          onSaved={done}
        />
      )}
      {dialog?.kind === "table" && (
        <ProgramRecordDialog
          record="table"
          title={dialog.row === null ? "Yeni masa" : "Masayı düzenle"}
          row={dialog.row}
          fields={[
            "hall",
            "name",
            "capacity",
            "shape",
            ...(dialog.row === null ? [] : ["active"]),
          ]}
          initial={{ hall: hall?.id }}
          onClose={() => setDialog(null)}
          onSaved={done}
        />
      )}
      {dialog?.kind === "codes" && (
        <TableCodesDialog hall={dialog.hall} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "many" && (
        <ManyTablesDialog
          hall={dialog.hall}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
    </>
  );
};

export { TablesPage };
