import {
  useEngine,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import { SettingsBlock, SettingsGroup } from "@handijitcom/app-kit/react";
import {
  ORDER_KINDS,
  ROLL_PAPERS,
  SETTING,
} from "@handijitcom/engine-restaurant";
import type {
  DrawerSettings,
  OrderKind,
  PrinterSettings,
  RollPaper,
  StationPrinter,
} from "@handijitcom/engine-restaurant";
import {
  Checkbox,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  ScaledInput,
  Select,
} from "@handijitcom/ui";
import type { ReactElement } from "react";

import { Stepper } from "../parts/stepper";
import { useDevices } from "../devices";
import type { Page } from "../kit";

type Printer = { readonly name: string; readonly displayName: string };

/** No printer, as an option: "" marks an empty box. */
const NONE = "none";
const NEW_PRINTER: StationPrinter = {
  printer: "",
  backup: "",
  paper: "receipt-80",
  copies: 1,
};

const PrinterField = ({
  hint,
  label,
  none,
  onChange,
  printers,
  value,
}: {
  readonly label: string;
  readonly hint?: string;
  /** What no printer means here. */
  readonly none: string;
  readonly printers: readonly Printer[];
  readonly value: string;
  readonly onChange: (value: string) => void;
}): ReactElement => (
  <FormGridItem span={6}>
    <Field label={label} {...(hint === undefined ? {} : { hint })}>
      {(control) => (
        <Select
          {...control}
          label={label}
          options={[
            { value: NONE, label: none },
            ...printers.map(({ displayName, name }) => ({
              value: name,
              label: displayName,
            })),
            // The chosen one also while it is not attached.
            ...(value === "" || printers.some(({ name }) => name === value)
              ? []
              : [{ value, label: `${value} (bağlı değil)` }]),
          ]}
          value={value === "" ? NONE : value}
          onChange={(chosen) => onChange(chosen === NONE ? "" : chosen)}
        />
      )}
    </Field>
  </FormGridItem>
);

const PaperField = ({
  onChange,
  value,
}: {
  readonly value: RollPaper;
  readonly onChange: (value: RollPaper) => void;
}): ReactElement => (
  <FormGridItem span={6}>
    <Field label="Kâğıt genişliği">
      {(control) => (
        <Select
          {...control}
          label="Kâğıt genişliği"
          options={[...ROLL_PAPERS]}
          value={value}
          onChange={onChange}
        />
      )}
    </Field>
  </FormGridItem>
);

type DeviceForm = {
  readonly printers: PrinterSettings;
  readonly drawer: DrawerSettings;
};

/** The kinds of order the program takes. */
const useKinds = (): readonly (typeof ORDER_KINDS)[number][] => {
  const { has } = useEngine();
  const isTaken = (kind: OrderKind): boolean =>
    kind === "table"
      ? has("floor")
      : kind === "counter" || kind === "takeaway" || has("delivery");
  return ORDER_KINDS.filter(({ value }) => isTaken(value));
};

/** Ayarlar › Cihazlar: the till's printer, the drawer and each place's slip printer with its backup. */
const useDeviceSettings = (): SettingsSectionState => {
  const { call } = useEngine();
  const ask = useDevices();
  const printers = useLoad(
    () => ask<readonly Printer[]>("hardware:printers"),
    []
  );
  const stations = useLoad(
    () =>
      call<Page<{ id: string; name: string }>>("kitchen.station:list", {
        limit: 100,
      }),
    []
  );
  const settings = useSettingsForm<DeviceForm>({
    keys: [SETTING.printers, SETTING.drawer],
    read: (values) => ({
      printers: values[SETTING.printers] as PrinterSettings,
      drawer: values[SETTING.drawer] as DrawerSettings,
    }),
    write: ({ drawer, printers: chosen }) => ({
      [SETTING.printers]: chosen,
      [SETTING.drawer]: drawer,
    }),
    savedText: "Cihazlar kaydedildi.",
  });
  const form = settings.form?.printers ?? null;
  const setForm = (chosen: PrinterSettings): void =>
    settings.setForm({ ...(settings.form as DeviceForm), printers: chosen });
  const drawer = settings.form?.drawer ?? null;
  const setDrawer = (values: Partial<DrawerSettings>): void => {
    const whole = settings.form as DeviceForm;
    settings.setForm({ ...whole, drawer: { ...whole.drawer, ...values } });
  };
  const kinds = useKinds();
  const known = printers.data ?? [];
  const change = (id: string, values: Partial<StationPrinter>): void => {
    if (form === null) return;
    setForm({
      ...form,
      stations: {
        ...form.stations,
        [id]: { ...(form.stations[id] ?? NEW_PRINTER), ...values },
      },
    });
  };
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content:
      form === null ? null : (
        <>
          <SettingsGroup title="Kasa yazıcısı">
            <SettingsBlock>
              <FormGrid>
                <PrinterField
                  label="Yazıcı"
                  none="Önce ekranda göster"
                  hint="Hesap, ödeme ve iade dökümleri bu yazıcıdan çıkar."
                  printers={known}
                  value={form.receipt.printer}
                  onChange={(printer) =>
                    setForm({ ...form, receipt: { ...form.receipt, printer } })
                  }
                />
                <PaperField
                  value={form.receipt.paper}
                  onChange={(paper) =>
                    setForm({ ...form, receipt: { ...form.receipt, paper } })
                  }
                />
              </FormGrid>
            </SettingsBlock>
          </SettingsGroup>
          <SettingsGroup title="Para çekmecesi">
            <SettingsBlock>
              <FormGrid>
                <FormGridItem span={6}>
                  <Field
                    label="Yazıcının ağ adresi"
                    hint="Çekmece, ağa bağlı fiş yazıcısının çekmece girişine takılır. Çekmece yoksa boş bırakın."
                  >
                    {(control) => (
                      <Input
                        {...control}
                        value={drawer?.host ?? ""}
                        maxLength={255}
                        placeholder="192.168.1.50"
                        onChange={(event) =>
                          setDrawer({ host: event.target.value.trim() })
                        }
                      />
                    )}
                  </Field>
                </FormGridItem>
                <FormGridItem span={6}>
                  <Field label="Bağlantı noktası" hint="Çoğu yazıcıda 9100.">
                    {(control) => (
                      <ScaledInput
                        {...control}
                        scaleDigits={0}
                        min={1}
                        max={65_535}
                        value={drawer?.port ?? 9_100}
                        onChange={(port) => setDrawer({ port: port ?? 9_100 })}
                      />
                    )}
                  </Field>
                </FormGridItem>
              </FormGrid>
            </SettingsBlock>
          </SettingsGroup>
          {(stations.data?.rows ?? []).map(({ id, name }) => {
            const own = form.stations[id] ?? NEW_PRINTER;
            return (
              <SettingsGroup key={id} title={`${name} yazıcısı`}>
                <SettingsBlock>
                  <FormGrid>
                    <PrinterField
                      label="Yazıcı"
                      none="Fiş basılmaz"
                      hint="Yazıcı yoksa sipariş mutfak ekranında görünür."
                      printers={known}
                      value={own.printer}
                      onChange={(printer) => change(id, { printer })}
                    />
                    <PrinterField
                      label="Yedek yazıcı"
                      none="Yok"
                      hint="İlk yazıcı yanıt vermezse fiş buradan çıkar."
                      printers={known}
                      value={own.backup}
                      onChange={(backup) => change(id, { backup })}
                    />
                    <PaperField
                      value={own.paper}
                      onChange={(paper) => change(id, { paper })}
                    />
                    <FormGridItem span={6}>
                      <Field label="Kaç nüsha">
                        {(control) => (
                          <Stepper
                            {...control}
                            label="Kaç nüsha"
                            min={1}
                            max={3}
                            value={own.copies}
                            onChange={(copies) => change(id, { copies })}
                          />
                        )}
                      </Field>
                    </FormGridItem>
                    <FormGridItem span={12}>
                      <Checkbox
                        label="Sipariş türüne göre ayrı yazıcı kullan"
                        hint="Paketler kapının, masalar mutfağın yazıcısından çıksın diye."
                        checked={own.byKind !== undefined}
                        onChange={(event) =>
                          change(id, {
                            byKind: event.target.checked ? {} : undefined,
                          })
                        }
                      />
                    </FormGridItem>
                    {own.byKind !== undefined &&
                      kinds.map(({ label, value }) => (
                        <PrinterField
                          key={value}
                          label={`${label} siparişleri`}
                          none="Yukarıdaki yazıcı"
                          printers={known}
                          value={own.byKind?.[value] ?? ""}
                          onChange={(printer) =>
                            change(id, {
                              byKind: {
                                ...own.byKind,
                                [value]: printer === "" ? undefined : printer,
                              },
                            })
                          }
                        />
                      ))}
                  </FormGrid>
                </SettingsBlock>
              </SettingsGroup>
            );
          })}
        </>
      ),
  };
};

export { useDeviceSettings };
