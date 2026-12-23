import {
  useEngine,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import { SettingsBlock, SettingsGroup } from "@handijitcom/app-kit/react";
import { ROLL_PAPERS, SETTING } from "@handijitcom/engine-restaurant";
import type {
  PrinterSettings,
  RollPaper,
  StationPrinter,
} from "@handijitcom/engine-restaurant";
import {
  Field,
  FormGrid,
  FormGridItem,
  QuantityStepper,
  Select,
} from "@handijitcom/ui";
import type { ReactElement } from "react";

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

/** Ayarlar › Cihazlar: the till's printer and each place's slip printer with its backup. */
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
  const settings = useSettingsForm<PrinterSettings>({
    keys: [SETTING.printers],
    read: (values) => values[SETTING.printers] as PrinterSettings,
    write: (form) => ({ [SETTING.printers]: form }),
    savedText: "Yazıcılar kaydedildi.",
  });
  const { form, setForm } = settings;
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
                  hint="Hesap dökümü bu yazıcıdan çıkar."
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
                          <QuantityStepper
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
