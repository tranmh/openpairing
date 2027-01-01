import { useFormat } from "@/i18n/use-format";

/**
 * Keep only the entries for rounds `<= roundNumber`. A result (or a bye
 * assigned in the pairing editor) in round k changes the points every later
 * round starts on, so those rounds' cached points-before are dropped and
 * reloaded on view; round k's own points-before (standings after k-1) stay.
 */
export function dropRoundsAfter<T>(
  byRound: Record<number, T>,
  roundNumber: number,
): Record<number, T> {
  const kept: Record<number, T> = {};
  let dropped = false;
  for (const [key, value] of Object.entries(byRound)) {
    if (Number(key) <= roundNumber) kept[Number(key)] = value;
    else dropped = true;
  }
  // Same reference when nothing changed, so a no-op skips the re-render.
  return dropped ? kept : byRound;
}

/**
 * The points a player (or a team's match points) carries INTO the round on
 * show, rendered inline after the rating: `(2100) · 2.5`. Same visual as the
 * public pairings page's `.cell-points` — bold ink, tabular figures — so the
 * arbiter can pair by score group at a glance in the manual pairing editor.
 *
 * `label` ("Punkte vor dieser Runde") is the hover tooltip and the
 * screen-reader prefix; the middle dot is decorative. Renders nothing when the
 * score is unknown (round 1, brackets, payload without scores).
 */
export function ScoreBefore({
  score,
  label,
}: {
  score: number | undefined;
  label: string;
}) {
  const format = useFormat();
  if (score === undefined) return null;
  return (
    <span
      className="num cell-points"
      data-testid="score-before"
      title={label}
      style={{
        marginLeft: 6,
        fontWeight: 600,
        color: "var(--bg-ink)",
        fontVariantNumeric: "tabular-nums",
        whiteSpace: "nowrap",
      }}
    >
      <span aria-hidden="true">· </span>
      <span className="sr-only">{label}: </span>
      {format.score(score)}
    </span>
  );
}
