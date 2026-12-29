import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { instantToZonedTime } from "@handijitcom/date";
import { SETTING } from "@handijitcom/engine-restaurant";
import type {
  FloorPlan,
  ReservationView,
} from "@handijitcom/engine-restaurant";
import {
  ChipGroup,
  DateField,
  Field,
  FormGridItem,
  Input,
  ScaledInput,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { useWrite } from "../kit";
import { PersonField } from "./picker";

/** The tables of the halls, chosen by their names with how many they seat. */
const TablesField = ({
  error,
  hint,
  onChange,
  value,
}: {
  readonly value: readonly string[];
  readonly onChange: (tables: string[]) => void;
  readonly hint?: string;
  readonly error?: string | undefined;
}): ReactElement => {
  const { call } = useEngine();
  const plan = useLoad(() => call<FloorPlan>("floor.plan"), []);
  const tables = plan.data?.tables ?? [];
  const halls = (plan.data?.halls ?? []).filter(({ id }) =>
    tables.some(({ hallId }) => hallId === id)
  );
  return (
    <>
      {halls.map((hall) => {
        const own = tables.filter(({ hallId }) => hallId === hall.id);
        const isFirst = hall.id === halls[0]?.id;
        const label = halls.length === 1 ? "Masa" : `Masa, ${hall.name}`;
        return (
          <FormGridItem key={hall.id} span={12}>
            <Field
              label={label}
              {...(isFirst && error !== undefined ? { error } : {})}
              {...(isFirst && hint !== undefined ? { hint } : {})}
            >
              {(control) => (
                <ChipGroup
                  {...control}
                  isMultiple
                  label={label}
                  options={own.map(({ capacity, id, name }) => ({
                    value: id,
                    label: `${name} (${String(capacity)})`,
                  }))}
                  value={value.filter((id) => own.some((one) => one.id === id))}
                  onChange={(chosen) =>
                    onChange([
                      ...value.filter(
                        (id) => !own.some((one) => one.id === id)
                      ),
                      ...chosen,
                    ])
                  }
                />
              )}
            </Field>
          </FormGridItem>
        );
      })}
    </>
  );
};

/** The hour a new one starts with: the evening's, or none once that has passed on its day. */
const usualHour = (day: string): string => {
  const { date, time } = instantToZonedTime(new Date());
  return `${day}T20:00` > `${date}T${time}` ? "20:00" : "";
};

/** Rezervasyon: for whom, when, how many, and on which tables. */
const BookDialog = ({
  contact = null,
  day,
  onClose,
  onDone,
  reservation,
}: {
  /** The customer a new one is begun from. */
  readonly contact?: string | null;
  /** The one that is changed; none is a new one. */
  readonly reservation?: ReservationView;
  /** The day a new one starts on. */
  readonly day: string;
  readonly onDone: () => void;
  readonly onClose: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const write = useWrite();
  const usual = useLoad(
    () =>
      call<Readonly<Record<string, { readonly value: unknown }>>>(
        "core.settings.get",
        { keys: [SETTING.reservedFor] }
      ),
    []
  );
  const [first] = useState({
    contactId: reservation?.contactId ?? contact,
    date: reservation?.startsAt.slice(0, 10) ?? day,
    time: reservation?.startsAt.slice(11) ?? usualHour(day),
    guests: (reservation?.guests ?? 2) as number | null,
    minutes: reservation?.minutes ?? null,
    tables: (reservation?.tables ?? []).map(({ id }) => id),
    note: reservation?.note ?? "",
  });
  const [form, setForm] = useState(first);
  const change = (values: Partial<typeof first>): void =>
    setForm({ ...form, ...values });
  const minutes =
    form.minutes ??
    (usual.data?.[SETTING.reservedFor]?.value as number | undefined) ??
    null;
  const { contactId, date, guests, note, tables, time } = form;
  return (
    <ActionDialog
      size="standard"
      title={
        reservation === undefined ? "Yeni rezervasyon" : "Rezervasyonu düzenle"
      }
      submitLabel="Kaydet"
      reads={[usual]}
      fields={["contactId", "startsAt", "tables", "guests", "minutes"]}
      isDirty={form !== first}
      missing={
        contactId === null
          ? "Müşteriyi seçin."
          : date === "" || time === ""
            ? "Günü ve saati yazın."
            : guests === null
              ? "Kaç kişi olduklarını yazın."
              : undefined
      }
      onClose={onClose}
      onSubmit={async () => {
        await write(
          "reservations.book",
          {
            ...(reservation === undefined
              ? {}
              : { id: reservation.id, version: reservation.version }),
            contactId,
            startsAt: `${date}T${time}`,
            guests,
            minutes,
            tables,
            note,
          },
          { done: "Rezervasyon kaydedildi.", onUndone: onDone }
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <PersonField
              label={term("contact")}
              isRequired
              value={contactId}
              error={problem("contactId")}
              onChange={(id) => change({ contactId: id })}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Gün" isRequired error={problem("startsAt")}>
              {(control) => (
                <DateField
                  {...control}
                  value={date}
                  onChange={(event) => change({ date: event.target.value })}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Saat" isRequired>
              {(control) => (
                <DateField
                  {...control}
                  type="time"
                  value={time}
                  onChange={(event) => change({ time: event.target.value })}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Kişi" isRequired error={problem("guests")}>
              {(control) => (
                <ScaledInput
                  {...control}
                  scaleDigits={0}
                  min={1}
                  max={999}
                  value={guests}
                  onChange={(value) => change({ guests: value })}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Kalacakları süre (dakika)" error={problem("minutes")}>
              {(control) => (
                <ScaledInput
                  {...control}
                  scaleDigits={0}
                  min={15}
                  max={1_440}
                  value={minutes}
                  onChange={(value) => change({ minutes: value })}
                />
              )}
            </Field>
          </FormGridItem>
          <TablesField
            value={tables}
            onChange={(chosen) => change({ tables: chosen })}
            error={problem("tables")}
            hint="Seçmezseniz masa geldiklerinde seçilir."
          />
          <FormGridItem span={12}>
            <Field label="Not">
              {(control) => (
                <Input
                  {...control}
                  value={note}
                  maxLength={300}
                  onChange={(event) => change({ note: event.target.value })}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** The guests came and no table was kept: where they sit. */
const SeatDialog = ({
  onClose,
  onSeat,
  reservation,
}: {
  readonly reservation: ReservationView;
  readonly onSeat: (tables: readonly string[]) => Promise<void>;
  readonly onClose: () => void;
}): ReactElement => {
  const [tables, setTables] = useState<readonly string[]>([]);
  return (
    <ActionDialog
      title="Masaya oturt"
      description={`${reservation.contact}, ${String(reservation.guests)} kişi`}
      submitLabel="Oturt"
      fields={["tables"]}
      isDirty={tables.length > 0}
      missing={tables.length === 0 ? "Oturacakları masayı seçin." : undefined}
      onClose={onClose}
      onSubmit={() => onSeat(tables)}
    >
      {(problem) => (
        <TablesField
          value={tables}
          onChange={setTables}
          error={problem("tables")}
        />
      )}
    </ActionDialog>
  );
};

export { BookDialog, SeatDialog };
