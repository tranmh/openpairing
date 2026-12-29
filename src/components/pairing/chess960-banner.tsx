"use client";

import { Chess960PositionBlock } from "@/components/chess960/position-block";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import type { Chess960Config } from "./pairing-types";
import { chess960BannerSp } from "./round-logic";

/**
 * The Chess960 starting position of the round on show: one banner in
 * TOURNAMENT / ROUND mode (with the override while the round is open and the
 * viewer may edit), and in GAME mode — where the games carry their own chips —
 * the "redraw all" row (`redrawAll`, in the markup of the view: inline styles
 * in PairingsView, Tailwind classes in TeamPairingsView and KnockoutView;
 * omitted: no row). Renders no markup of its own.
 */
export function Chess960Banner({
  tournamentId,
  chess960,
  round,
  readOnly,
  onUpdated,
  redrawAll,
}: {
  tournamentId: string;
  chess960: Chess960Config | null;
  /** The round on show; null: nothing is shown (no round, or one still loading). */
  round: { roundNumber: number; status: string; chess960Sp?: number | null } | null;
  readOnly: boolean;
  /** A position was changed: reload the round (or the page). */
  onUpdated: (roundNumber: number) => void;
  redrawAll?: "inline-style" | "tailwind";
}) {
  // Starting position shown in the one-per-round banner (TOURNAMENT/ROUND
  // modes); GAME mode shows per-row / per-board chips instead.
  const bannerSp = chess960BannerSp(chess960, round);

  return (
    <>
      {round && bannerSp !== null && (
        <Chess960PositionBlock
          sp={bannerSp}
          actions={
            round.status !== "COMPLETED" && !readOnly ? (
              <PositionOverrideDialog
                tournamentId={tournamentId}
                roundNumber={round.roundNumber}
                currentSp={bannerSp}
                onUpdated={() => onUpdated(round.roundNumber)}
              />
            ) : undefined
          }
        />
      )}
      {redrawAll && round && chess960 && chess960.mode === "GAME" && round.status !== "COMPLETED" && !readOnly && (
        <div
          {...(redrawAll === "inline-style"
            ? { className: "print:hidden", style: { display: "flex", justifyContent: "flex-end" } }
            : { className: "flex justify-end print:hidden" })}
        >
          <PositionOverrideDialog
            tournamentId={tournamentId}
            roundNumber={round.roundNumber}
            currentSp={null}
            redrawAll
            onUpdated={() => onUpdated(round.roundNumber)}
          />
        </div>
      )}
    </>
  );
}
