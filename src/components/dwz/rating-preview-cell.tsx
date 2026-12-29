import type { DwzSnapshot } from "@/lib/dwz/types";
import type { EloSnapshot } from "@/lib/fide/elo-change";
import type { RatingPreviewOrder, StandingsRow } from "@/lib/tiebreak/types";

/**
 * System-aware rating-change preview for standings tables.
 *
 * Shows up to two estimates — a FIDE **Elo** change and a German **DWZ**
 * change — ordered by the tournament's rating priority (`RatingPreviewOrder`).
 * A player who has both an Elo and a DWZ sees both lines; a player with only
 * one sees just that one; a player with neither sees "—".
 *
 * Each estimate is unofficial — the caveat lives in the column header tooltip.
 * "Elo" / "DWZ" are rating-system proper nouns, not translated.
 */

function deltaColorClass(delta: number): string {
  return delta > 0
    ? "text-emerald-600 dark:text-emerald-400"
    : delta < 0
      ? "text-rose-600 dark:text-rose-400"
      : "text-muted-foreground";
}

function sign(delta: number): string {
  return delta > 0 ? "+" : delta < 0 ? "" : "±";
}

function ChangeLine({
  label,
  ratingOld,
  ratingNew,
  delta,
}: {
  label: string;
  ratingOld: number;
  ratingNew: number;
  delta: number;
}) {
  return (
    <span className="tabular-nums whitespace-nowrap">
      <span className="text-muted-foreground">{label} </span>
      <span className="text-muted-foreground">{ratingOld}</span>
      <span className="text-muted-foreground"> → </span>
      <span className="font-semibold">{ratingNew}</span>{" "}
      <span className={deltaColorClass(delta)}>
        ({sign(delta)}
        {delta})
      </span>
    </span>
  );
}

function FirstDwzLine({ ratingNew }: { ratingNew: number }) {
  // First DWZ assignment — no prior rating to subtract from.
  return (
    <span className="tabular-nums whitespace-nowrap">
      <span className="text-muted-foreground">DWZ </span>
      <span className="font-semibold">{ratingNew}</span>
    </span>
  );
}

export function RatingPreviewCell({
  dwz,
  elo,
  order,
}: {
  dwz: DwzSnapshot | undefined;
  elo: EloSnapshot | undefined;
  order: RatingPreviewOrder;
}) {
  const showDwz = !!dwz && !dwz.insufficient;
  const showElo = !!elo && !elo.insufficient;

  if (!showDwz && !showElo) {
    return <span className="text-muted-foreground">—</span>;
  }

  const eloLine = showElo ? (
    <ChangeLine
      key="elo"
      label="Elo"
      ratingOld={elo!.ratingOld}
      ratingNew={elo!.ratingNew}
      delta={elo!.delta}
    />
  ) : null;

  const dwzLine = showDwz ? (
    dwz!.isFirstDwz ? (
      <FirstDwzLine key="dwz" ratingNew={dwz!.ratingNew} />
    ) : (
      <ChangeLine
        key="dwz"
        label="DWZ"
        ratingOld={dwz!.ratingOld}
        ratingNew={dwz!.ratingNew}
        delta={dwz!.delta}
      />
    )
  ) : null;

  const lines =
    order === "ELO_FIRST" ? [eloLine, dwzLine] : [dwzLine, eloLine];

  return (
    <span className="flex flex-col items-end gap-0.5 text-xs leading-tight">
      {lines.filter(Boolean)}
    </span>
  );
}

/**
 * Whether any row has a meaningful rating-change preview (Elo or DWZ). Used to
 * hide the column entirely when no player is rated in either system.
 */
export function anyPlayerHasRatingPreview(rows: StandingsRow[]): boolean {
  return rows.some(
    (r) =>
      (!!r.dwz && !r.dwz.insufficient) || (!!r.elo && !r.elo.insufficient),
  );
}
