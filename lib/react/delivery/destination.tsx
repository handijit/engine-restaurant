import {
  ProgramRecordDialog,
  readAll,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import type { OutOfZoneRule } from "@handijitcom/engine-restaurant";
import {
  Alert,
  Field,
  FormGridItem,
  MoneyInput,
  ScaledInput,
  Select,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { moneyText } from "../kit";
import { NO_REASON, ReasonFields, reasonOf } from "../parts/reason-fields";

type Address = {
  readonly id: string;
  readonly label: string;
  readonly neighborhood: string | null;
  readonly address: string;
  readonly access_note: string | null;
};
type Zone = {
  readonly id: string;
  readonly name: string;
  readonly min_order: number;
  readonly fee: number;
  readonly eta_min: number | null;
};
type Found = {
  readonly zone: string | null;
  readonly rule: OutOfZoneRule;
};
/** Where an order goes now; none of a new one. */
type Current = {
  readonly address: string | null;
  readonly zone: string | null;
  readonly fee: number;
  readonly minutes: number | null;
};
/** What the user chose; what is left alone follows the address and its zone. */
type Chosen = {
  readonly address?: string | null;
  readonly zone?: string | null;
  readonly fee?: number | null;
  readonly minutes?: number | null;
};
type Destination = {
  readonly fields: (
    problem?: (field: string) => string | undefined
  ) => ReactElement;
  /** What the order is opened or changed with. */
  readonly asked: () => Readonly<Record<string, unknown>>;
  readonly isDirty: boolean;
  /** What a form drawn from it waits for. */
  readonly reads: readonly FormRead[];
  /** The least the zone is served for. */
  readonly minOrder: number;
};

type Kept = {
  readonly contact: string | null;
  readonly chosen: Chosen;
  readonly reason: typeof NO_REASON;
};
const NOTHING_CHOSEN: Omit<Kept, "contact"> = {
  chosen: {},
  reason: NO_REASON,
};
const NO_ADDRESSES: readonly Address[] = [];

/** What is asked of an address; whose it is is known. */
const ADDRESS_FIELDS = [
  "label",
  "neighborhood",
  "address",
  "district",
  "city",
  "access_note",
] as const;

/** No zone, as an option: "" marks an empty box. */
const OUTSIDE = "none";
const nothing = (): undefined => undefined;

/** Where an order is brought: the customer's address, its zone, what bringing costs and until when. */
const useDestination = (
  contact: string | null,
  current?: Current
): Destination => {
  const { call } = useEngine();
  // Kept with whose it is: what was chosen for one customer is never another's.
  const [kept, setKept] = useState<Kept>({ ...NOTHING_CHOSEN, contact });
  const { chosen, reason } = kept.contact === contact ? kept : NOTHING_CHOSEN;
  const keep = (values: Partial<typeof NOTHING_CHOSEN>): void =>
    setKept({ chosen, reason, ...values, contact });
  const [isAdding, setAdding] = useState(false);
  const addresses = useLoad(
    async () => ({
      contact,
      rows:
        contact === null
          ? []
          : await readAll<Address>(call, "party.address:list", {
              filters: { contact: [contact] },
            }),
    }),
    [contact]
  );
  const zones = useLoad(() => readAll<Zone>(call, "delivery.zone:list"), []);
  // Until this customer's own addresses are read, those of the one before are nobody's.
  const rows =
    addresses.data?.contact === contact ? addresses.data.rows : NO_ADDRESSES;
  const known = rows.some(({ id }) => id === chosen.address)
    ? chosen.address
    : undefined;
  const address = known ?? current?.address ?? rows[0]?.id ?? null;
  const zoneOf = useLoad(
    async () =>
      address === null
        ? null
        : {
            address,
            ...(await call<Found>("delivery.zone.of", { address })),
          },
    [address]
  );
  const found = zoneOf.data?.address === address ? zoneOf.data : null;
  const isMoved =
    current === undefined ||
    chosen.zone !== undefined ||
    (known !== undefined && known !== current.address);
  const zoneId =
    chosen.zone !== undefined
      ? chosen.zone
      : isMoved
        ? (found?.zone ?? null)
        : (current?.zone ?? null);
  const all = zones.data ?? [];
  const zone = all.find(({ id }) => id === zoneId);
  const isOutside =
    isMoved &&
    all.length > 0 &&
    address !== null &&
    found !== null &&
    zone === undefined;
  const fee =
    chosen.fee !== undefined
      ? chosen.fee
      : isMoved
        ? (zone?.fee ?? 0)
        : (current?.fee ?? 0);
  const minutes =
    chosen.minutes !== undefined
      ? chosen.minutes
      : current === undefined
        ? (zone?.eta_min ?? null)
        : current.minutes;
  const change = (values: Chosen): void =>
    keep({ chosen: { ...chosen, ...values } });
  const said = rows.find(({ id }) => id === address)?.access_note;
  return {
    isDirty: Object.keys(chosen).length > 0 || reason !== NO_REASON,
    minOrder: zone?.min_order ?? 0,
    reads: [addresses, zones, zoneOf],
    asked: () => ({
      ...(isMoved && address !== null ? { address } : {}),
      ...(chosen.zone === undefined ? {} : { zone: chosen.zone }),
      ...(chosen.fee === undefined ? {} : { fee: chosen.fee ?? 0 }),
      ...(chosen.minutes === undefined ? {} : { minutes: chosen.minutes }),
      ...(isOutside && reason.reasonId !== null
        ? { reason: reasonOf(reason) }
        : {}),
    }),
    fields: (problem = nothing) => (
      <>
        <FormGridItem span={12}>
          <div className="restaurant-person">
            <Field
              label="Adres"
              isRequired
              error={problem("address")}
              {...(said ? { hint: said } : {})}
            >
              {(control) => (
                <Select
                  {...control}
                  label="Adres"
                  isDisabled={rows.length === 0}
                  placeholder={
                    contact === null ? "Önce müşteriyi seçin" : "Adresi yok"
                  }
                  options={rows.map((row) => ({
                    value: row.id,
                    label: [row.label, row.neighborhood, row.address]
                      .filter(Boolean)
                      .join(", "),
                  }))}
                  value={address ?? ""}
                  onChange={(id) => {
                    // Another address has its own zone and fee.
                    keep({
                      reason: NO_REASON,
                      chosen: {
                        address: id,
                        ...(chosen.minutes === undefined
                          ? {}
                          : { minutes: chosen.minutes }),
                      },
                    });
                  }}
                />
              )}
            </Field>
            {contact !== null && (
              <WriteButton
                type="button"
                size={UISize.SMALL}
                variant={UIVariant.GHOST}
                onClick={() => setAdding(true)}
              >
                Yeni adres
              </WriteButton>
            )}
          </div>
        </FormGridItem>
        {all.length > 0 && address !== null && (
          <FormGridItem span={12}>
            <Field
              label="Teslimat bölgesi"
              error={problem("zone")}
              {...(zone !== undefined && zone.min_order > 0
                ? { hint: `En az ${moneyText(zone.min_order)} sipariş.` }
                : {})}
            >
              {(control) => (
                <Select
                  {...control}
                  label="Teslimat bölgesi"
                  options={[
                    { value: OUTSIDE, label: "Bölgelerin dışında" },
                    ...all.map(({ id, name }) => ({ value: id, label: name })),
                  ]}
                  value={zone?.id ?? OUTSIDE}
                  onChange={(id) =>
                    change({ zone: id === OUTSIDE ? null : id })
                  }
                />
              )}
            </Field>
          </FormGridItem>
        )}
        {isOutside &&
          (found?.rule === "block" ? (
            <FormGridItem span={12}>
              <Alert tone="warning" variant="inline">
                Bu adres teslimat bölgelerinin dışında; sipariş alınmaz. Kuralı
                Paket servis &gt; Kurallar’da değiştirebilirsiniz.
              </Alert>
            </FormGridItem>
          ) : (
            <ReasonFields
              kind="out_of_zone"
              label="Bölge dışına neden gidiyor"
              given={reason}
              onChange={(given) => keep({ reason: given })}
              error={problem("reason")}
            />
          ))}
        <FormGridItem span={6}>
          <Field label="Teslimat ücreti" error={problem("fee")}>
            {(control) => (
              <MoneyInput
                {...control}
                minorDigits={2}
                currency="TL"
                value={fee}
                onChange={(value) => change({ fee: value })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Kaç dakikada" error={problem("minutes")}>
            {(control) => (
              <ScaledInput
                {...control}
                scaleDigits={0}
                min={5}
                max={1_440}
                value={minutes}
                onChange={(value) => change({ minutes: value })}
              />
            )}
          </Field>
        </FormGridItem>
        {isAdding && (
          <ProgramRecordDialog
            record="address"
            title="Yeni adres"
            size="standard"
            fields={[...ADDRESS_FIELDS]}
            initial={{ contact }}
            onClose={() => setAdding(false)}
            onSaved={({ id }) => {
              setAdding(false);
              addresses.reload();
              change({ address: id });
            }}
          />
        )}
      </>
    ),
  };
};

export type { Current };
export { ADDRESS_FIELDS, useDestination };
