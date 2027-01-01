import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { GameResult } from "@/generated/prisma/client";
import type { DwzHistoryPayload } from "@/lib/dwz/loader";
import type { PlayerCard } from "@/lib/player-card";
import { PlayerCardBody } from "@/components/pairing/player-card-body";
import { firstDwzNeedsPoints, needsMoreFirstDwzGames } from "@/lib/dwz/calculator";
import { RatingPreviewCell } from "./rating-preview-cell";
import {
  RatingHistoryChart,
  type RatingChartPoint,
} from "./dwz-history-chart";

function resultLabel(
  result: GameResult,
  isWhite: boolean,
  t: { win: string; draw: string; loss: string; byeOrForfeit: string },
): { text: string; className: string } {
  switch (result) {
    case "DRAW":
    case "HALF_POINT_BYE":
      return { text: t.draw, className: "text-muted-foreground" };
    case "WHITE_WIN":
      return isWhite
        ? { text: t.win, className: "text-emerald-700 dark:text-emerald-400 font-medium" }
        : { text: t.loss, className: "text-rose-700 dark:text-rose-400" };
    case "BLACK_WIN":
      return !isWhite
        ? { text: t.win, className: "text-emerald-700 dark:text-emerald-400 font-medium" }
        : { text: t.loss, className: "text-rose-700 dark:text-rose-400" };
    case "BYE":
      return { text: t.win, className: "text-muted-foreground" };
    case "WHITE_WIN_FORFEIT":
    case "BLACK_WIN_FORFEIT":
    case "DOUBLE_FORFEIT":
    case "DRAW_FORFEIT":
    case "ZERO_POINT_BYE":
    case "NOT_PLAYED":
      return { text: t.byeOrForfeit, className: "text-muted-foreground italic" };
    default:
      return { text: "—", className: "text-muted-foreground" };
  }
}

export async function PlayerDetailView({
  payload,
  card,
  backHref,
  headerAction,
}: {
  payload: DwzHistoryPayload;
  /** The player's figures and games over all stages. */
  card?: PlayerCard | null;
  backHref: string;
  /** Extra control beside the back link (the public page's "Notify me" bell). */
  headerAction?: React.ReactNode;
}) {
  const tp = await getTranslations("player");
  const ts = await getTranslations("standings");

  const finalDwz =
    [...payload.history].reverse().find((r) => r.snapshot !== null)?.snapshot ??
    undefined;
  const finalElo =
    [...payload.elo.history].reverse().find((r) => r.snapshot !== null)
      ?.snapshot ?? undefined;

  const resultT = {
    win: tp("win"),
    draw: tp("draw"),
    loss: tp("loss"),
    byeOrForfeit: tp("byeOrForfeit"),
  };

  // Chart points per system.
  const dwzPoints: RatingChartPoint[] = payload.history.map((row) => ({
    round: row.roundNumber,
    rating:
      row.snapshot && !row.snapshot.insufficient ? row.snapshot.ratingNew : null,
    delta:
      row.snapshot && !row.snapshot.insufficient ? row.snapshot.delta : null,
    opponentName: row.game?.opponentName,
    opponentRating: row.game?.opponentRating,
  }));
  const eloPoints: RatingChartPoint[] = payload.elo.history.map((row) => ({
    round: row.roundNumber,
    rating:
      row.snapshot && !row.snapshot.insufficient ? row.snapshot.ratingNew : null,
    delta:
      row.snapshot && !row.snapshot.insufficient ? row.snapshot.delta : null,
    opponentName: row.game?.opponentName,
    opponentRating: row.game?.opponentRating,
  }));

  const hasDwz = dwzPoints.some((p) => p.rating !== null);
  const hasElo = eloPoints.some((p) => p.rating !== null);

  const dwzSection = hasDwz ? (
    <section className="space-y-3" key="dwz">
      <h2 className="text-lg font-semibold">{tp("dwzHistoryTitle")}</h2>
      <p className="text-xs text-muted-foreground">{tp("dwzHistoryCaption")}</p>
      <RatingHistoryChart
        points={dwzPoints}
        startingRating={payload.player.ratingOld}
        label="DWZ"
      />
    </section>
  ) : null;

  const eloSection = hasElo ? (
    <section className="space-y-3" key="elo">
      <h2 className="text-lg font-semibold">{tp("eloHistoryTitle")}</h2>
      <p className="text-xs text-muted-foreground">{tp("eloHistoryCaption")}</p>
      <RatingHistoryChart
        points={eloPoints}
        startingRating={payload.elo.ratingOld}
        label="Elo"
      />
    </section>
  ) : null;

  const chartSections =
    payload.ratingPreviewOrder === "ELO_FIRST"
      ? [eloSection, dwzSection]
      : [dwzSection, eloSection];

  // Per-round table: opponent + result are shared; DWZ + Elo previews side by side.
  const eloByRound = new Map(
    payload.elo.history.map((r) => [r.roundNumber, r.snapshot]),
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{payload.player.name}</h1>
        {headerAction ? (
          <div className="flex flex-wrap items-center justify-end gap-3 print:hidden">
            {headerAction}
            <Link href={backHref} className="text-sm text-primary underline">
              {tp("backToStandings")}
            </Link>
          </div>
        ) : (
          <Link
            href={backHref}
            className="text-sm text-primary underline print:hidden"
          >
            {tp("backToStandings")}
          </Link>
        )}
      </div>

      {payload.player.publicRemark && (
        <p className="text-sm" data-testid="player-public-remark">
          <span className="font-medium">{tp("remark")}: </span>
          {payload.player.publicRemark}
        </p>
      )}

      <div className="grid gap-3 rounded-md border p-4 text-sm md:grid-cols-2 lg:grid-cols-4">
        <div>
          <span className="font-medium">{tp("natRating")}: </span>
          {payload.player.ratingOld > 0 ? payload.player.ratingOld : "—"}
        </div>
        <div>
          <span className="font-medium">{tp("born")}: </span>
          {payload.player.birthDate
            ? payload.player.birthDate.toISOString().slice(0, 10)
            : "—"}
        </div>
        <div>
          <span className="font-medium">{ts("ratingPreview")}: </span>
          <RatingPreviewCell
            dwz={finalDwz}
            elo={finalElo}
            order={payload.ratingPreviewOrder}
          />
        </div>
      </div>

      {card && (
        <section className="space-y-3" data-testid="player-statistics">
          <h2 className="text-lg font-semibold">{(await getTranslations("playerCard"))("title")}</h2>
          <PlayerCardBody card={card} />
        </section>
      )}

      {chartSections.filter(Boolean)}

      <section className="space-y-3">
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-3 py-2 text-left font-medium w-16">{tp("round")}</th>
                <th className="px-3 py-2 text-left font-medium">{tp("opponent")}</th>
                <th className="px-3 py-2 text-right font-medium">{tp("color")}</th>
                <th className="px-3 py-2 text-right font-medium">{tp("result")}</th>
                {/* The preview's numbers, not the DSB's evaluation. */}
                <th className="px-3 py-2 text-right font-medium" title={ts("dwzPreviewTooltip")}>
                  {ts("dwzPreview")}
                </th>
                <th className="px-3 py-2 text-right font-medium">Elo</th>
              </tr>
            </thead>
            <tbody>
              {payload.history.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-center text-muted-foreground">
                    {tp("dwzHistoryEmpty")}
                  </td>
                </tr>
              )}
              {payload.history.map((row) => {
                const game = row.game;
                const isBye = !game || game.isBye || game.isForfeit;
                const rawGame = payload.rawGames.find(
                  (rg) => rg.roundNumber === row.roundNumber,
                );
                const result =
                  game && !isBye
                    ? resultLabel(
                        rawGame?.result ?? "NOT_PLAYED",
                        rawGame?.isWhite ?? true,
                        resultT,
                      )
                    : { text: tp("byeOrForfeit"), className: "text-muted-foreground italic" };
                const colorLabel = rawGame
                  ? rawGame.isWhite
                    ? tp("white")
                    : tp("black")
                  : "—";
                const eloSnap = eloByRound.get(row.roundNumber) ?? undefined;
                return (
                  <tr key={row.roundNumber} className="border-b">
                    <td className="px-3 py-2 tabular-nums">{row.roundNumber}</td>
                    <td className="px-3 py-2">
                      {game?.opponentName ?? tp("noOpponent")}
                      {game?.opponentRating ? (
                        <span className="ml-1 text-muted-foreground">
                          ({game.opponentRating})
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right">{colorLabel}</td>
                    <td className={`px-3 py-2 text-right ${result.className}`}>{result.text}</td>
                    <td className="px-3 py-2 text-right">
                      <DeltaCell delta={cumDelta(row.snapshot)} />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <DeltaCell delta={cumDelta(eloSnap)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {needsMoreFirstDwzGames(finalDwz, payload.player.ratingOld) ? (
          <p className="text-xs text-muted-foreground">{tp("firstDwzNeedsMoreGames")}</p>
        ) : null}
        {firstDwzNeedsPoints(finalDwz, payload.player.ratingOld) ? (
          <p className="text-xs text-muted-foreground">{tp("firstDwzNeedsPoints")}</p>
        ) : null}
      </section>
    </div>
  );
}

function cumDelta(
  snapshot: { delta: number; insufficient: boolean } | null | undefined,
): number | null {
  if (!snapshot || snapshot.insufficient) return null;
  return snapshot.delta;
}

function DeltaCell({ delta }: { delta: number | null }) {
  const className =
    delta === null
      ? "text-muted-foreground"
      : delta > 0
        ? "text-emerald-800 dark:text-emerald-400"
        : delta < 0
          ? "text-rose-800 dark:text-rose-400"
          : "text-muted-foreground";
  return (
    <span className={`tabular-nums ${className}`}>
      {delta === null ? "—" : `${delta > 0 ? "+" : ""}${delta}`}
    </span>
  );
}
