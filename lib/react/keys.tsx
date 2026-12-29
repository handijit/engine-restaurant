import { useNavigation } from "@handijitcom/app-kit/react";
import type { ProgramShortcut } from "@handijitcom/app-kit/react";
import type { MenuItemId } from "@handijitcom/engine-restaurant";
import { toast } from "@handijitcom/ui";
import { createContext, useContext, useEffect, useRef } from "react";

import type { Route } from "./routes";

/** What a key asks for: a page of the menu, or a step of the order on the screen. */
type KeyId = "sale" | "delivery" | "tables" | "cash" | "pay" | "send" | "bill";
type KeyHandlers = Partial<Readonly<Record<KeyId, () => void>>>;

type Key = {
  readonly id: KeyId;
  readonly shortcut: string;
  readonly label: string;
  /** The menu item a program must have for it. */
  readonly item?: MenuItemId;
  /** It is about the order on the screen: without one it says so. */
  readonly isOfOrder?: boolean;
};

/** The till's keys; F1 is the shell's own. */
const KEYS: readonly Key[] = [
  { id: "sale", shortcut: "F2", label: "Satış", item: "sale" },
  { id: "delivery", shortcut: "F3", label: "Paket servis", item: "delivery" },
  { id: "pay", shortcut: "F4", label: "Ödeme al", isOfOrder: true },
  { id: "send", shortcut: "F5", label: "gönder", isOfOrder: true },
  { id: "tables", shortcut: "F6", label: "Masalar", item: "tables" },
  { id: "bill", shortcut: "F8", label: "Hesap yazdır", isOfOrder: true },
  { id: "cash", shortcut: "F9", label: "Kasa", item: "cash" },
];

type Keyboard = {
  /** Whether a screen answered it. */
  readonly press: (key: KeyId) => boolean;
  /** Answers the keys until it is taken off. */
  readonly listen: (handlers: () => KeyHandlers) => () => void;
};

/** Hands a key pressed on the frame to whoever stands inside it and answers it. */
const createKeyboard = (): Keyboard => {
  const listeners = new Set<() => KeyHandlers>();
  return {
    press: (key) => {
      const asked = [...listeners].flatMap((handlers) => handlers()[key] ?? []);
      for (const run of asked) run();
      return asked.length > 0;
    },
    listen: (handlers) => {
      listeners.add(handlers);
      return () => {
        listeners.delete(handlers);
      };
    },
  };
};

const KeyboardContext = createContext<Keyboard>(createKeyboard());

/** The keys a screen answers while it is on view. */
const useKeys = (handlers: KeyHandlers): void => {
  const keyboard = useContext(KeyboardContext);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => keyboard.listen(() => latest.current), [keyboard]);
};

/** The keys that open a page of the menu, on every screen. */
const MenuKeys = (): null => {
  const { navigate } = useNavigation<Route>();
  useKeys({
    sale: () => navigate({ view: "sale" }),
    delivery: () => navigate({ view: "delivery" }),
    tables: () => navigate({ view: "tables" }),
    cash: () => navigate({ view: "cash" }),
  });
  return null;
};

/** The frame's shortcuts of a program with that menu. */
const shortcutsOf = (
  menu: readonly MenuItemId[],
  { press }: Keyboard,
  term: (key: string) => string
): readonly ProgramShortcut[] =>
  KEYS.filter(({ item }) => item === undefined || menu.includes(item)).map(
    ({ id, isOfOrder = false, label, shortcut }) => ({
      id: `restaurant.${id}`,
      shortcut,
      label: id === "send" ? `${term("sendTo")} ${label}` : label,
      group: "Satış",
      run: () => {
        if (!press(id) && isOfOrder)
          toast.warning(
            menu.includes("tables")
              ? "Önce bir masa ya da sipariş açın."
              : "Önce sipariş açın."
          );
      },
    })
  );

export { createKeyboard, KeyboardContext, MenuKeys, shortcutsOf, useKeys };
