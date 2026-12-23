import { WriteButton } from "@handijitcom/app-kit/react";
import { UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { useRun } from "../kit";

type ListedRow = { readonly id: string; readonly version: number };

/** "Sil" at the end of a row: done at once, and taken back from its message. */
const RemoveButton = ({
  channel,
  row,
  name,
  onChanged,
}: {
  /** The record's channel (`core.reason`). */
  readonly channel: string;
  readonly row: ListedRow;
  /** What the button's name and the message call it. */
  readonly name: string;
  /** After the removal, and after it is taken back. */
  readonly onChanged: () => void;
}): ReactElement => {
  const run = useRun();
  return (
    <WriteButton
      type="button"
      variant={UIVariant.GHOST}
      size={UISize.SMALL}
      aria-label={`Sil: ${name}`}
      onClick={(event) => {
        // The row under it opens on a click.
        event.stopPropagation();
        void run(
          `${channel}:remove`,
          { id: row.id, version: row.version },
          { done: `${name} silindi.`, onUndone: onChanged }
        ).then(onChanged);
      }}
    >
      Sil
    </WriteButton>
  );
};

export type { ListedRow };
export { RemoveButton };
