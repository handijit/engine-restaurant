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
  done = `${name} silindi.`,
  onChanged,
}: {
  /** The record's channel (`core.reason`). */
  readonly channel: string;
  readonly row: ListedRow;
  /** What the button's name and the message call it. */
  readonly name: string;
  /** What is said when it is done. Default: "<name> silindi." */
  readonly done?: string;
  /** After the removal, and after it is taken back. */
  readonly onChanged: () => void;
}): ReactElement => {
  const { isBusy, run } = useRun();
  return (
    <WriteButton
      type="button"
      variant={UIVariant.GHOST}
      size={UISize.SMALL}
      isLoading={isBusy}
      aria-label={`Sil: ${name}`}
      onClick={(event) => {
        // The row under it opens on a click.
        event.stopPropagation();
        void run(
          `${channel}:remove`,
          { id: row.id, version: row.version },
          { done, onUndone: onChanged }
        ).then(onChanged);
      }}
    >
      Sil
    </WriteButton>
  );
};

export type { ListedRow };
export { RemoveButton };
