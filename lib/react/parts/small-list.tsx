import { RecordListSettings } from "@handijitcom/app-kit/program-react";
import type { RecordListSettingsProps } from "@handijitcom/app-kit/program-react";
import type { ReactElement } from "react";
import { useState } from "react";

import { RemoveButton } from "./remove-button";
import type { ListedRow } from "./remove-button";

/** A record's short list as a tab: its rows open its dialog, and each can be removed. */
const SmallList = <Row extends ListedRow>({
  channel,
  nameOf,
  columns,
  ...list
}: RecordListSettingsProps<Row> & {
  readonly channel: string;
  readonly nameOf: (row: Row) => string;
}): ReactElement => {
  const [round, setRound] = useState(0);
  return (
    <RecordListSettings<Row>
      key={round}
      {...list}
      columns={[
        ...columns,
        {
          key: "actions",
          srLabel: "İşlemler",
          align: "end",
          isPrintHidden: true,
          render: (row) => (
            <RemoveButton
              channel={channel}
              row={row}
              name={nameOf(row)}
              onChanged={() => setRound((value) => value + 1)}
            />
          ),
        },
      ]}
    />
  );
};

export { SmallList };
