/** Where a reservation stands, with the colour it is shown in (`ux/restaurant.md` section 3). */
const RESERVATION_STATUSES = Object.freeze([
  { value: "booked", label: "Bekleniyor", tone: "warning" },
  { value: "confirmed", label: "Teyit edildi", tone: "info" },
  { value: "seated", label: "Oturdu", tone: "success" },
  { value: "no_show", label: "Gelmedi", tone: "danger" },
  { value: "cancelled", label: "İptal", tone: "neutral" },
] as const);

type ReservationStatus = (typeof RESERVATION_STATUSES)[number]["value"];

/** A table kept for a guest at an hour; times are the company's wall clock. */
type ReservationView = {
  readonly id: string;
  readonly version: number;
  readonly contactId: string;
  readonly contact: string;
  readonly phone: string | null;
  /** `2026-12-24T20:00`. */
  readonly startsAt: string;
  readonly minutes: number;
  readonly guests: number;
  readonly tables: readonly { readonly id: string; readonly name: string }[];
  readonly status: ReservationStatus;
  readonly note: string;
  /** They are to be called, to ask whether they are coming. */
  readonly isToCall: boolean;
  /** The order they were seated with. */
  readonly orderId: string | null;
};

const labelOfReservation = (status: ReservationStatus): string =>
  (
    RESERVATION_STATUSES.find(
      ({ value }) => value === status
    ) as (typeof RESERVATION_STATUSES)[number]
  ).label;

export type { ReservationStatus, ReservationView };
export { labelOfReservation, RESERVATION_STATUSES };
