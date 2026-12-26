import { formatDay } from "@handijitcom/app-kit";
import {
  useEngine,
  useNumberSettings,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  RulesPanel,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import {
  OUTPUT,
  RESERVATION_STATUSES,
  SETTING,
} from "@handijitcom/engine-restaurant";
import type {
  ReservationStatus,
  ReservationView,
} from "@handijitcom/engine-restaurant";
import {
  DataTable,
  DateField,
  formatPhone,
  IconButton,
  Menu,
  Select,
  StatusBadge,
  UIVariant,
} from "@handijitcom/ui";
import type { MenuItem } from "@handijitcom/ui";
import { dateCell, numberCell, textCell } from "@handijitcom/ui/table-cells";
import type { FC, ReactElement } from "react";
import { useState } from "react";
import { ThreeDots } from "react-bootstrap-icons";

import { useRun, useWrite } from "../kit";
import { Message } from "../parts/message";
import { BookDialog, SeatDialog } from "../parts/reservation-dialogs";
import type { ReservationTab, Route } from "../routes";
import { useListed } from "../use-listed";
import type { Frame } from "../use-listed";
import { readOnly, useCellWrite } from "../parts/cells";

type Dialog =
  | { readonly kind: "book" }
  | {
      readonly kind: "edit" | "message" | "seat";
      readonly of: ReservationView;
    };

/** Every status, as an option: "" marks an empty box. */
const ANY = "all";

const isWaited = ({ status }: ReservationView): boolean =>
  status === "booked" || status === "confirmed";
const tablesText = ({ tables }: ReservationView): string =>
  tables.length === 0 ? "Seçilmedi" : tables.map(({ name }) => name).join(", ");

const Rules = (): ReactElement => {
  const plan = useNumberSettings([
    {
      key: SETTING.reservedBefore,
      label: "Masada kaç dakika önce görünsün",
      hint: "Masalar bölümünde masanın üstünde “Rezerve” yazar.",
      min: 0,
      max: 1_440,
      refusal: "0 ile 1.440 dakika arasında yazın.",
    },
    {
      key: SETTING.reservedFor,
      label: "Bir rezervasyon kaç dakika sürer",
      hint: "Yeni rezervasyona bu süre yazılır; her birinde değiştirebilirsiniz.",
      min: 15,
      max: 1_440,
      refusal: "15 ile 1.440 dakika arasında yazın.",
    },
    {
      key: SETTING.callBefore,
      label: "Teyit etmeyen müşteri kaç saat önce aransın",
      hint: "O saatte rezervasyonun yanında ve Bugün’de “Aranacak” yazar. 0 yazarsanız yazmaz.",
      min: 0,
      max: 72,
      refusal: "0 ile 72 saat arasında yazın.",
    },
  ]);
  return (
    <RulesPanel sections={[{ id: "plan", label: "Rezervasyon", ...plan }]} />
  );
};

const Reservations = ({
  day,
  frame,
  hasDay,
}: {
  readonly frame: Frame;
  /** The day shown; the list shows all from it on. */
  readonly day: string;
  readonly hasDay: boolean;
}): ReactElement => {
  const { print } = useEngine();
  const navigation = useNavigation<Route>();
  const { run } = useRun();
  const write = useWrite();
  const writeCell = useCellWrite();
  const [status, setStatus] = useState<ReservationStatus | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const list = useListed<ReservationView>("reservations.list", {
    input: hasDay ? { from: day, to: day } : status === null ? {} : { status },
    placeholder: "Müşteri ya da telefon ara",
  });
  const close = (): void => setDialog(null);
  /** Changes one thing of it from its cell, as its dialog does. */
  const rebook = (
    {
      contactId,
      guests,
      id,
      minutes,
      note,
      startsAt,
      tables,
      version,
    }: ReservationView,
    said: Partial<Pick<ReservationView, "guests" | "note" | "startsAt">>
  ): Promise<string | null> =>
    writeCell(
      "reservations.book",
      {
        id,
        version,
        contactId,
        startsAt,
        guests,
        minutes,
        tables: tables.map((table) => table.id),
        note,
        ...said,
      },
      list.reload
    );
  const seat = async (
    { id }: ReservationView,
    tables?: readonly string[]
  ): Promise<void> => {
    await write(
      "reservations.seat",
      { id, ...(tables === undefined ? {} : { tables }) },
      { done: "Masa açıldı.", onUndone: list.reload }
    );
    list.reload();
  };
  const mark = (step: string, { id }: ReservationView, done: string): void => {
    void run(
      `reservations.${step}`,
      { id },
      { done, onUndone: list.reload }
    ).then(list.reload);
  };
  const actionsOf = (row: ReservationView): MenuItem[] => [
    {
      id: "seat",
      label: "Geldiler, masayı aç",
      onSelect: () => {
        if (row.tables.length === 0) setDialog({ kind: "seat", of: row });
        else
          void run(
            "reservations.seat",
            { id: row.id },
            { done: "Masa açıldı.", onUndone: list.reload }
          ).then(list.reload);
      },
    },
    ...(row.status === "booked"
      ? [
          {
            id: "confirm",
            label: "Teyit edildi",
            onSelect: () => mark("confirm", row, "Teyit edildi."),
          },
        ]
      : []),
    ...(row.isToCall
      ? [
          {
            id: "called",
            label: "Arandı",
            onSelect: () => mark("called", row, "Arandı olarak yazıldı."),
          },
        ]
      : []),
    {
      id: "message",
      label: "Mesaj yaz",
      onSelect: () => setDialog({ kind: "message", of: row }),
    },
    {
      id: "edit",
      label: "Düzenle",
      onSelect: () => setDialog({ kind: "edit", of: row }),
    },
    {
      id: "no-show",
      label: "Gelmediler",
      onSelect: () => mark("noShow", row, "Gelmedi olarak yazıldı."),
    },
    {
      id: "cancel",
      label: "İptal et",
      isDanger: true,
      onSelect: () => mark("cancel", row, "Rezervasyon iptal edildi."),
    },
  ];
  const add = {
    label: "Yeni rezervasyon",
    isWrite: true,
    onClick: () => setDialog({ kind: "book" }),
  };
  return (
    <>
      <ListPage
        {...frame}
        {...list.page}
        {...(status === null || hasDay
          ? {}
          : {
              isFiltered: true,
              onClearFilter: () => {
                list.page.onClearFilter?.();
                setStatus(null);
              },
            })}
        primaryAction={add}
        actions={
          <div className="restaurant-actions">
            {hasDay ? (
              <>
                <DateField
                  aria-label="Gün"
                  value={day}
                  onChange={(event) => {
                    if (event.target.value !== "")
                      navigation.replace({
                        view: "reservations",
                        day: event.target.value,
                      });
                  }}
                />
                <WriteButton
                  isWrite={false}
                  type="button"
                  variant={UIVariant.SECONDARY}
                  onClick={() =>
                    print({ output: OUTPUT.reservationList, record: day })
                  }
                >
                  Günü yazdır
                </WriteButton>
              </>
            ) : (
              <Select
                label="Durum"
                options={[
                  { value: ANY, label: "Bütün durumlar" },
                  ...RESERVATION_STATUSES.map(({ label, value }) => ({
                    value: value as string,
                    label,
                  })),
                ]}
                value={status ?? ANY}
                onChange={(value) =>
                  setStatus(value === ANY ? null : (value as ReservationStatus))
                }
              />
            )}
          </div>
        }
        empty={{
          title: hasDay ? "Bu güne rezervasyon yok." : "Henüz rezervasyon yok.",
          description:
            "Müşteri, saat, kişi sayısı ve masayı yazın; saati yaklaşınca masanın üstünde görünür.",
          action: add,
        }}
      >
        <DataTable<ReservationView>
          label="Rezervasyonlar"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={(row) => {
            if (row.orderId !== null)
              navigation.navigate({ view: "order", id: row.orderId });
            else if (isWaited(row)) setDialog({ kind: "edit", of: row });
          }}
          columns={readOnly("page", [
            {
              key: "at",
              label: "Saat",
              isAlwaysVisible: true,
              render: ({ startsAt }) =>
                hasDay
                  ? startsAt.slice(11)
                  : `${formatDay(startsAt.slice(0, 10))} ${startsAt.slice(11)}`,
              edit: dateCell({
                type: hasDay ? "time" : "datetime-local",
                canEdit: isWaited,
                value: ({ startsAt }) =>
                  hasDay ? startsAt.slice(11) : startsAt,
                onSave: (row, at) =>
                  at === null
                    ? Promise.resolve("Günü ve saati yazın.")
                    : rebook(row, {
                        startsAt: hasDay
                          ? `${row.startsAt.slice(0, 10)}T${at}`
                          : at,
                      }),
              }),
            },
            {
              key: "contact",
              label: "Müşteri",
              isAlwaysVisible: true,
              render: ({ contact, phone }) => (
                <div className="restaurant-cell">
                  <span>{contact}</span>
                  {phone !== null && <span>{formatPhone(phone)}</span>}
                </div>
              ),
            },
            {
              key: "guests",
              label: "Kişi",
              isNumeric: true,
              render: ({ guests }) => String(guests),
              edit: numberCell({
                min: 1,
                max: 999,
                canEdit: isWaited,
                value: ({ guests }) => guests,
                onSave: (row, guests) =>
                  guests === null
                    ? Promise.resolve("Kaç kişi olduklarını yazın.")
                    : rebook(row, { guests }),
              }),
            },
            { key: "tables", label: "Masa", render: tablesText },
            {
              key: "note",
              label: "Not",
              render: ({ note }) => (note === "" ? "–" : note),
              edit: textCell({
                maxLength: 300,
                canEdit: isWaited,
                value: ({ note }) => note,
                onSave: (row, note) => rebook(row, { note }),
              }),
            },
            {
              key: "status",
              label: "Durum",
              isAlwaysVisible: true,
              render: ({ isToCall, status: now }) => {
                if (isToCall)
                  return <StatusBadge tone="warning">Aranacak</StatusBadge>;
                const known = RESERVATION_STATUSES.find(
                  ({ value }) => value === now
                );
                return (
                  <StatusBadge tone={known?.tone ?? "neutral"}>
                    {known?.label}
                  </StatusBadge>
                );
              },
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              align: "end",
              isAlwaysVisible: true,
              render: (row) =>
                isWaited(row) ? (
                  <Menu
                    label={`İşlemler: ${row.contact}`}
                    align="end"
                    trigger={
                      <IconButton
                        label={`İşlemler: ${row.contact}`}
                        icon={<ThreeDots />}
                        size="sm"
                      />
                    }
                    items={actionsOf(row)}
                  />
                ) : null,
            },
          ])}
        />
      </ListPage>
      {dialog?.kind === "book" && (
        <BookDialog day={day} onDone={list.reload} onClose={close} />
      )}
      {dialog?.kind === "edit" && (
        <BookDialog
          day={day}
          reservation={dialog.of}
          onDone={list.reload}
          onClose={close}
        />
      )}
      {dialog?.kind === "seat" && (
        <SeatDialog
          reservation={dialog.of}
          onSeat={(tables) => seat(dialog.of, tables)}
          onClose={close}
        />
      )}
      {dialog?.kind === "message" && (
        <Message
          to={{ name: dialog.of.contact, phone: dialog.of.phone }}
          asks={["reservation", "reservationReminder"].map((kind) => ({
            kind,
            values: {
              tarih: formatDay(dialog.of.startsAt.slice(0, 10)),
              saat: dialog.of.startsAt.slice(11),
              kişi: String(dialog.of.guests),
            },
          }))}
          onClose={close}
        />
      )}
    </>
  );
};

/** Rezervasyonlar: a day's guests by their hour, and all of them. */
const ReservationsPage: FC<{
  readonly tab?: ReservationTab;
  readonly day?: string;
}> = ({ day = today(), tab = "day" }) => {
  const navigation = useNavigation<Route>();
  const frame: Frame = {
    title: "Rezervasyonlar",
    testId: "reservations",
    tabs: {
      activeId: tab,
      onChange: (id) =>
        navigation.replace({ view: "reservations", tab: id as ReservationTab }),
      items: [
        { id: "day", label: "Gün" },
        { id: "list", label: "Liste" },
        { id: "rules", label: "Kurallar" },
      ],
    },
  };
  return tab === "rules" ? (
    <ListPage {...frame} panel={<Rules />} />
  ) : (
    <Reservations key={tab} frame={frame} day={day} hasDay={tab === "day"} />
  );
};

export { ReservationsPage };
