import { useTranslations } from "next-intl";
import { MatchTable } from "@/components/knockout/match-table";
import { useHalves } from "@/components/knockout/points";
import { PlayerName } from "@/components/pairing/player-card";
import { nextOpenCell, type MatchView } from "@/lib/knockout/match-view";

/**
 * A 1-against-1 match at a glance: both players, the large score, how it
 * stands, and its games as the match table. The same on the arbiter's page,
 * the public page, the kiosk, the projector and the print-out; no hooks but
 * the texts. `players`: the names open the statistics.
 */
export function MatchScore({
  match,
  levelIsDraw,
  players = false,
}: {
  match: MatchView;
  /** The match may end level (`koTiebreakPolicy` DRAW). */
  levelIsDraw: boolean;
  players?: boolean;
}) {
  const t = useTranslations("matchFormat");
  const tk = useTranslations("knockout");
  const tp = useTranslations("pairing");
  const halves = useHalves();
  const next = nextOpenCell(match);
  const winner = match.winnerId === null ? null : match.a?.id === match.winnerId ? match.a : match.b;
  const status = winner
    ? match.totalA === match.totalB
      ? t("afterTiebreak", { name: winner.name })
      : t("wins", { name: winner.name })
    : match.status === "level"
      ? levelIsDraw
        ? t("drawn")
        : tk("entry.level")
      : next
        ? tp("match", { index: match.cells.indexOf(next) + 1 })
        : null;
  const name = (side: MatchView["a"]) => (
    <span className={`match-score-name${side && side.id === match.winnerId ? " won" : ""}`}>
      {side ? <PlayerName id={players ? side.id : undefined} name={side.name} /> : "–"}
    </span>
  );
  return (
    <section className="match-score" data-testid="match-score" aria-label={`${match.a?.name ?? "–"} – ${match.b?.name ?? "–"}`}>
      <div className="match-score-head" dir="ltr">
        {name(match.a)}
        <strong className="match-score-points" data-testid="match-score-points">
          {`${halves(match.totalA ?? 0)} : ${halves(match.totalB ?? 0)}`}
        </strong>
        {name(match.b)}
      </div>
      {status && <p className="match-score-status">{status}</p>}
      {match.cells.length > 0 && <MatchTable match={match} />}
    </section>
  );
}
