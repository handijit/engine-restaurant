import { MessageDialog } from "@handijitcom/app-kit/program-react";
import type { MessageAsk } from "@handijitcom/app-kit/program-react";
import { MESSAGE_TEXTS } from "@handijitcom/engine-restaurant";
import type { ReactElement } from "react";

/** "Mesaj yaz": the program sends nothing; WhatsApp opens with the text. */
const Message = ({
  asks,
  onClose,
  to,
}: {
  readonly to: { readonly name: string; readonly phone: string | null };
  readonly asks: readonly MessageAsk[];
  readonly onClose: () => void;
}): ReactElement => (
  <MessageDialog
    texts={MESSAGE_TEXTS}
    asks={asks}
    recipient={to}
    onClose={onClose}
  />
);

export { Message };
