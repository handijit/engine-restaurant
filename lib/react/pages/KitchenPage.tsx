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
  Button,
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

/** One order at one place: its dishes, each marked ready with a press. */
const Card = ({
  card: { lines, minutes, name, station, targetMin },
  onMark,
}: {
  readonly card: BoardCard;
  readonly onMark: (
    lines: readonly string[],
    status: "ready" | "served"
  ) => void;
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
        {lines.map(
          ({ id, name: dish, note, options, portion, qty, status }) => (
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
              <WriteButton
                type="button"
                size={UISize.SMALL}
                variant={UIVariant.SECONDARY}
                aria-label={`${status === "ready" ? "Servis edildi" : "Hazır"}: ${dish}`}
                onClick={() =>
                  onMark([id], status === "ready" ? "served" : "ready")
                }
              >
                {status === "ready" ? "Servis edildi" : "Hazır"}
              </WriteButton>
            </li>
          )
        )}
      </ul>
      <WriteButton
        type="button"
        variant={UIVariant.PRIMARY}
        onClick={() =>
          cooking.length === 0
            ? onMark(
                lines.map(({ id }) => id),
                "served"
              )
            : onMark(
                cooking.map(({ id }) => id),
                "ready"
              )
        }
      >
        {cooking.length === 0 ? "Hepsi servis edildi" : "Hepsi hazır"}
      </WriteButton>
    </article>
  );
};

/** Mutfak ekranı: what waits at a place, the oldest first, and the slips that did not come out. */
const KitchenPage: FC<{ readonly station?: string }> = ({ station = ALL }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const run = useRun();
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
  const mark = (lines: readonly string[], status: "ready" | "served"): void => {
    void run(
      "kitchen.mark",
      { lines, status },
      {
        done: status === "ready" ? "Hazır." : "Servis edildi.",
        onUndone: load.reload,
      }
    ).then(load.reload);
  };
  return (
    <Page
      title="Mutfak ekranı"
      layout="fill"
      testId="kitchen"
      {...(isWindow
        ? {}
        : {
            actions: (
              <Button
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => void openWindow()}
              >
                Ayrı pencerede aç
              </Button>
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
                    void print(data.unprinted.map(({ ticket }) => ticket)).then(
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
                description="Mutfağa gönderilen ürünler burada çıkar."
              />
            ) : (
              <div className="restaurant-tickets" data-far={isWindow}>
                {data.cards.map((card) => (
                  <Card
                    key={`${card.orderId}:${card.stationId}`}
                    card={card}
                    onMark={mark}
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
