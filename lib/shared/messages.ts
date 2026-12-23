/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  readonly label: string;
  readonly setting: string;
  readonly marks: readonly string[];
};

/** What a text about a reservation fills. */
const VISIT = ["tarih", "saat", "kişi"];

/**
 * The program's ready texts (ORTAK section 13: the program sends nothing, the user presses Send
 * in WhatsApp). Every text also has {müşteri}, {firma} and {telefon}.
 */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([
  {
    kind: "reservation",
    label: "Rezervasyon teyidi",
    setting: "messaging.text.reservation",
    marks: VISIT,
  },
  {
    kind: "reservationReminder",
    label: "Rezervasyon hatırlatması",
    setting: "messaging.text.reservationReminder",
    marks: VISIT,
  },
  {
    kind: "onTheWay",
    label: "Sipariş yolda",
    setting: "messaging.text.onTheWay",
    marks: ["siparişNo", "tutar"],
  },
]);

export type { MessageText };
export { MESSAGE_TEXTS };
