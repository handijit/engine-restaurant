import { formatDateTime } from "@handijitcom/app-kit";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { PatternState, WriteButton } from "@handijitcom/app-kit/react";
import type { RemovedProduct } from "@handijitcom/engine-restaurant";
import { Button, Modal, Text, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { useRun } from "../kit";

/** Silinen ürünler: what was taken off the menu for good, each brought back with one press. */
const RemovedDialog = ({
  onClose,
  onRestored,
}: {
  readonly onClose: () => void;
  readonly onRestored: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const { run } = useRun();
  const load = useLoad(
    () => call<readonly RemovedProduct[]>("catalog.removed"),
    []
  );
  const rows = load.data ?? [];
  return (
    <Modal
      isOpen
      size="standard"
      title="Silinen ürünler"
      onClose={onClose}
      footer={
        <Button type="button" variant={UIVariant.SECONDARY} onClick={onClose}>
          Kapat
        </Button>
      }
    >
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
      >
        {rows.length === 0 ? (
          <Text>Silinen ürün yok.</Text>
        ) : (
          <ul className="restaurant-shares">
            {rows.map(({ groupName, id, isMenu, name, removedAt, version }) => (
              <li key={id}>
                <span>{[name, groupName].filter(Boolean).join(" · ")}</span>
                <span>{formatDateTime(removedAt)}</span>
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  aria-label={`Geri getir: ${name}`}
                  onClick={async () => {
                    const back = await run(
                      `catalog.${isMenu ? "menu" : "product"}:restore`,
                      { id, version },
                      { done: `${name} geri getirildi.` }
                    );
                    if (back === undefined) return;
                    load.reload();
                    onRestored();
                  }}
                >
                  Geri getir
                </WriteButton>
              </li>
            ))}
          </ul>
        )}
      </PatternState>
    </Modal>
  );
};

export { RemovedDialog };
