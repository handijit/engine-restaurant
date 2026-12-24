import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
  useDocumentChoiceSettings,
  useMessageTextSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import type { SettingsSectionId } from "@handijitcom/app-kit/react";
import {
  ALL_RECORDS,
  isImported,
  MESSAGE_TEXTS,
} from "@handijitcom/engine-restaurant";
import type { FC } from "react";

import type { Route } from "../routes";
import { SeriesList } from "../parts/series-list";
import { useDeviceSettings } from "./device-settings";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSectionId;
};

const HAS_IMPORT = ALL_RECORDS.some(isImported);

/**
 * Ayarlar: the program itself, a closed list of sections (TASARIM section 2). A record of the engine
 * has its menu item; a small list is a tab of the page it is chosen on, and a rule stands in that
 * page's last tab, Kurallar: `<ListPage panel={<RulesPanel sections={…} />} …>`.
 */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useNavigation<Route>();
  const company = useCompanySettings();
  const documents = useDocumentChoiceSettings();
  const devices = useDeviceSettings();
  const messages = useMessageTextSettings({ texts: MESSAGE_TEXTS });
  return (
    <SettingsPage
      sections={[
        { id: "company", ...company },
        { id: "documents", ...documents },
        ...(MESSAGE_TEXTS.length === 0
          ? []
          : [
              {
                id: "messages" as const,
                ...messages,
              },
            ]),
        { id: "series", content: <SeriesList /> },
        { id: "devices", ...devices },
        {
          id: "transfer",
          content: (
            <>
              {HAS_IMPORT && (
                <ImportSettings
                  onStart={() => navigation.navigate({ view: "import" })}
                />
              )}
              <ExportSettings />
            </>
          ),
        },
        { id: "sample", content: <SampleSettings /> },
        {
          id: "backup",
          content: <BackupSettings bridge={bridge} />,
        },
        {
          id: LICENSE_SECTION,
          content: <LicenseSettingsSection />,
        },
      ]}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };
