import {
  ProgramRecordDialog,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import { DUTIES } from "@handijitcom/engine-restaurant";
import type { Duty } from "@handijitcom/engine-restaurant";
import { formatPhone, StatusBadge } from "@handijitcom/ui";
import type { FC } from "react";
import { useState } from "react";

import { labelIn } from "../kit";
import { TabbedList } from "../parts/list";
import { RemoveButton } from "../parts/remove-button";
import type { Route, StaffTab } from "../routes";

type Employee = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly duty: Duty;
  readonly phone: string | null;
  readonly active: boolean;
};

/** Personel: who serves, takes the money and brings the order; chosen from a list, never signed in. */
const StaffPage: FC<{ readonly tab?: StaffTab }> = ({ tab }) => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const [edited, setEdited] = useState<Employee | "new" | null>(null);
  const [round, setRound] = useState(0);
  const refresh = (): void => setRound((value) => value + 1);
  const add = {
    label: "Yeni çalışan",
    isWrite: true,
    onClick: () => setEdited("new"),
  };
  return (
    <>
      <TabbedList<Employee>
        key={round}
        testId="staff"
        title={term("employee.plural")}
        channel="staff.employee"
        noun="kişi"
        placeholder="Ad ya da telefon ara"
        tab={tab}
        onTab={(id) =>
          navigation.replace({ view: "staff", tab: id as StaffTab })
        }
        tabs={[
          {
            id: "active",
            label: "Çalışanlar",
            filters: { active: true },
            empty: {
              title: "Henüz çalışan yok.",
              description:
                "Garson, kasiyer ve kuryeleri ekleyin; adisyonda ve pakette listeden seçilirler.",
              action: add,
            },
          },
          {
            id: "left",
            label: "Ayrılanlar",
            filters: { active: false },
            empty: { title: "Ayrılan yok." },
          },
          {
            id: "all",
            label: "Tümü",
            empty: { title: "Henüz çalışan yok.", action: add },
          },
        ]}
        primaryAction={add}
        onOpen={setEdited}
        columns={[
          {
            key: "name",
            label: "Ad",
            isAlwaysVisible: true,
            render: ({ name }) => name,
          },
          {
            key: "duty",
            label: "Görev",
            render: ({ duty }) =>
              duty === "waiter" ? term("waiter") : labelIn(DUTIES, duty),
          },
          {
            key: "phone",
            label: "Telefon",
            render: ({ phone }) => (phone === null ? "–" : formatPhone(phone)),
          },
          {
            key: "active",
            label: "Durum",
            render: ({ active }) => (
              <StatusBadge tone={active ? "success" : "neutral"}>
                {active ? "Çalışıyor" : "Ayrıldı"}
              </StatusBadge>
            ),
          },
          {
            key: "remove",
            srLabel: "Sil",
            align: "end",
            render: (row) => (
              <RemoveButton
                channel="staff.employee"
                row={row}
                name={row.name}
                onChanged={refresh}
              />
            ),
          },
        ]}
      />
      {edited !== null && (
        <ProgramRecordDialog
          record="employee"
          title={edited === "new" ? "Yeni çalışan" : "Çalışanı düzenle"}
          row={edited === "new" ? null : edited}
          onClose={() => setEdited(null)}
          onSaved={() => {
            setEdited(null);
            refresh();
          }}
        />
      )}
    </>
  );
};

export { StaffPage };
