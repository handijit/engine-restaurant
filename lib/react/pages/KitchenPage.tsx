import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  Page,
  PatternState,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { KITCHEN_WINDOW, ONE } from "@handijitcom/engine-restaurant";
import type { BoardCard, UnprintedSlip } from "@handijitcom/engine-restaurant";
import {
  Alert,
  ChipGroup,
  EmptyState,
  formatNumber,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";

import { useKitchenWindow, usePrintSlips } from "../devices";
import { minutesText, useRun } from "../kit";
import type { Page as Rows } from "../kit";
import type { Route } from "../routes";
import { useRepeat } from "../use-repeat";

/** Every place at once. */
const ALL = "all";
const EVERY_SECONDS = 10;

/** Marks dishes of a card as ready, or as served once they are. */
const MarkButton = ({
  dish,
  isReady,
  lines,
  onMarked,
}: {
  /** The one dish it marks; left out, it marks them all. */
  readonly dish?: string;
  readonly isReady: boolean;
  readonly lines: BoardCard["lines"];
  readonly onMarked: () => void;
}): ReactElement => {
  const { isBusy, run } = useRun();
  const label = isReady ? "Servis edildi" : "Hazır";
  return (
    <WriteButton
      type="button"
      variant={UIVariant.SECONDARY}
      isLoading={isBusy}
      {...(dish === undefined
        ? {}
        : { size: UISize.SMALL, "aria-label": `${label}: ${dish}` })}
      onClick={() => {
        void run(
          "kitchen.mark",
          {
            lines: lines.map(({ id }) => id),
            status: isReady ? "served" : "ready",
          },
          { done: `${label}.`, onUndone: onMarked }
        ).then(onMarked);
      }}
    >
      {dish === undefined
        ? `Hepsi ${isReady ? "servis edildi" : "hazır"}`
        : label}
    </WriteButton>
  );
};

/** One order at one place: its dishes, each marked ready with a press. */
const Card = ({
  card: { lines, minutes, name, station, targetMin },
  onMarked,
}: {
  readonly card: BoardCard;
  readonly onMarked: () => void;
}): ReactElement => {
  const cooking = lines.filter(({ status }) => status === "sent");
  const isLate =
    cooking.length > 0 && targetMin !== null && minutes > targetMin;
  return (
    <article
      className="restaurant-ticket"
      data-tone={isLate ? "danger" : cooking.length === 0 ? "success" : "info"}
      aria-label={`${name}, ${station}`}
    >
      <header>
        <strong>{name}</strong>
        <span>{station}</span>
        <StatusBadge
          tone={
            isLate ? "danger" : cooking.length === 0 ? "success" : "neutral"
          }
        >
          {cooking.length === 0
            ? "Hazır"
            : `${minutesText(minutes)}${isLate ? ", gecikti" : ""}`}
        </StatusBadge>
      </header>
      <ul>
        {lines.map((line) => {
          const { id, name: dish, note, options, portion, qty, status } = line;
          return (
            <li key={id} data-ready={status === "ready"}>
              <div>
                <strong>
                  {`${formatNumber(qty / ONE, 2)} x ${[dish, portion].filter(Boolean).join(" · ")}`}
                </strong>
                {options.map(({ effect, id: option, kitchenLabel }) => (
                  <span key={option} data-effect={effect}>
                    {kitchenLabel}
                  </span>
                ))}
                {note !== "" && <span>{`Not: ${note}`}</span>}
              </div>
              <MarkButton
                dish={dish}
                isReady={status === "ready"}
                lines={[line]}
                onMarked={onMarked}
              />
            </li>
          );
        })}
      </ul>
      <MarkButton
        isReady={cooking.length === 0}
        lines={cooking.length === 0 ? lines : cooking}
        onMarked={onMarked}
      />
    </article>
  );
};

/** Mutfak ekranı: what waits at a place, the oldest first, and the slips that did not come out. */
const KitchenPage: FC<{ readonly station?: string }> = ({ station = ALL }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const print = usePrintSlips();
  const openWindow = useKitchenWindow();
  // The same screen is drawn in the program and in the window of its own.
  const isWindow = window.location.pathname === KITCHEN_WINDOW.path;
  const load = useLoad(async () => {
    const [cards, stations, unprinted] = await Promise.all([
      call<readonly BoardCard[]>("kitchen.board", {
        station: station === ALL ? null : station,
      }),
      call<Rows<{ id: string; name: string }>>("kitchen.station:list", {
        limit: 100,
      }),
      call<readonly UnprintedSlip[]>("kitchen.unprinted"),
    ]);
    return { cards, stations: stations.rows, unprinted };
  }, [station]);
  useRepeat(EVERY_SECONDS, load.reload);
  const { data } = load;
  return (
    <Page
      title="Mutfak ekranı"
      layout="fill"
      testId="kitchen"
      {...(isWindow
        ? {}
        : {
            actions: (
              <WriteButton
                isWrite={false}
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => openWindow()}
              >
                Ayrı pencerede aç
              </WriteButton>
            ),
          })}
    >
      <PatternState
        isLoading={data === null}
        error={load.error}
        onRetry={load.reload}
      >
        {data !== null && (
          <>
            <ChipGroup
              label="Hazırlık noktası"
              options={[
                { value: ALL, label: "Hepsi" },
                ...data.stations.map(({ id, name }) => ({
                  value: id,
                  label: name,
                })),
              ]}
              value={station}
              onChange={(value) => {
                if (value !== null)
                  navigation.replace({ view: "kitchen", station: value });
              }}
            />
            {data.unprinted.length > 0 && (
              <Alert tone="danger" variant="inline">
                {`Basılamayan fiş: ${data.unprinted
                  .map(({ name, station: place }) => `${name} (${place})`)
                  .join(", ")}. `}
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.SECONDARY}
                  onClick={() =>
                    print(data.unprinted.map(({ ticket }) => ticket)).then(
                      load.reload
                    )
                  }
                >
                  Yeniden bas
                </WriteButton>
              </Alert>
            )}
            {data.cards.length === 0 ? (
              <EmptyState
                title="Hazırlanacak ürün yok."
                description="Gönderilen ürünler burada çıkar."
              />
            ) : (
              <div className="restaurant-tickets" data-far={isWindow}>
                {data.cards.map((card) => (
                  <Card
                    key={`${card.orderId}:${card.stationId}`}
                    card={card}
                    onMarked={load.reload}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </PatternState>
    </Page>
  );
};

export { KitchenPage };
