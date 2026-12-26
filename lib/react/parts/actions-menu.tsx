import { IconButton, Menu, Spinner } from "@handijitcom/ui";
import type { MenuItem } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";
import { ThreeDots } from "react-bootstrap-icons";

/**
 * The ⋯ of an order or of a line. The menu closes at the press: when an action answers a promise ⋯
 * is at work until then and no other is taken. In a `DataTable` row ui's own `Menu` does it.
 */
const ActionsMenu = ({
  items,
  label,
}: {
  readonly label: string;
  readonly items: MenuItem[];
}): ReactElement => {
  const running = useRef(false);
  const [isWorking, setWorking] = useState(false);
  const start = async (work: MenuItem["onSelect"]): Promise<void> => {
    if (running.current) return;
    const answer: unknown = work();
    if (!(answer instanceof Promise)) return;
    running.current = true;
    setWorking(true);
    try {
      await answer;
    } finally {
      running.current = false;
      setWorking(false);
    }
  };
  return (
    <Menu
      label={label}
      align="end"
      trigger={
        <IconButton
          label={label}
          icon={isWorking ? <Spinner size="sm" label="" /> : <ThreeDots />}
          aria-busy={isWorking}
          size="sm"
        />
      }
      items={items.map((item) => ({
        ...item,
        isDisabled: isWorking || item.isDisabled,
        // eslint-disable-next-line handijit/no-dropped-press -- `start` shows the wait on ⋯ and takes no other action
        onSelect: () => void start(item.onSelect),
      }))}
    />
  );
};

export { ActionsMenu };
