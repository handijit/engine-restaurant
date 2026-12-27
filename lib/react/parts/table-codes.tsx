import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { OUTPUT, SETTING } from "@handijitcom/engine-restaurant";
import { Field, FormGridItem, Input } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";

type Stored = Readonly<
  Record<string, { readonly value: string; readonly version: number | null }>
>;

/** As it is typed: "menu.ornek.com" is an address too. */
const addressOf = (typed: string): string | null => {
  const text = typed.trim();
  const whole = /^https?:\/\//iu.test(text) ? text : `https://${text}`;
  return URL.canParse(whole) && new URL(whole).hostname.includes(".")
    ? whole
    : null;
};

/** A hall's tables with the code that opens the menu; the menu's address is asked once. */
const TableCodesDialog = ({
  hall,
  onClose,
}: {
  readonly hall: { readonly id: string; readonly name: string };
  readonly onClose: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const stored = useLoad(
    () => call<Stored>("core.settings.get", { keys: [SETTING.menuLink] }),
    []
  );
  const [typed, setTyped] = useState<string | null>(null);
  const known = stored.data?.[SETTING.menuLink];
  const value = typed ?? known?.value ?? "";
  const link = addressOf(value);
  return (
    <ActionDialog
      title={`${hall.name}: masa karekodları`}
      description="Misafir masadaki kodu okutunca menünüz telefonunda açılır. İsteyene basılı fiyat listesi ayrıca verilir."
      submitLabel="Yazdır"
      reads={[stored]}
      fields={["value"]}
      isDirty={typed !== null}
      missing={link === null ? "Menünüzün internet adresini yazın." : undefined}
      onClose={onClose}
      onSubmit={async () => {
        if (link !== known?.value)
          await call("core.settings.save", {
            key: SETTING.menuLink,
            value: link,
            ...(known?.version == null ? {} : { version: known.version }),
          });
        await print({ output: OUTPUT.tableCode, record: hall.id });
      }}
    >
      {(problem) => (
        <FormGridItem span={12}>
          <Field
            label="Menünüzün internet adresi"
            hint="Sitenizdeki menü sayfası ya da menü dosyanızın bağlantısı."
            error={problem("value")}
            isRequired
          >
            {(control) => (
              <Input
                {...control}
                inputMode="url"
                value={value}
                onChange={(event) => setTyped(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

export { TableCodesDialog };
