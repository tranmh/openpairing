/**
 * The public match card of a league match (docs/plans/team-leagues.md,
 * Phase 6): both teams (linked to their team pages), the score with its
 * marks (unconfirmed / held / official), date, venue, postponed marker, the
 * club remark, and the boards — board, the home and away player with title
 * and rating, the colour of the home player, the result (forfeits in words,
 * the official score beside the played result). Server component; the data
 * is `buildMatchCard` (src/lib/league/match-card.ts).
 */
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import type { MatchCard, CardPlayer } from "@/lib/league/match-card";
import { LEAGUE_TIME_ZONE } from "@/lib/league/match-facts";
import { formatResult } from "@/lib/reports/format";

function PlayerCell({ player, empty }: { player: CardPlayer | null; empty: string }) {
  if (!player) return <span className="text-muted-foreground">{empty}</span>;
  return (
    <span>
      {player.title && <span className="font-semibold" style={{ marginRight: 4 }}>{player.title}</span>}
      {player.name}
      {player.rating > 0 && <span className="text-muted-foreground" style={{ marginLeft: 6 }}>({player.rating})</span>}
    </span>
  );
}

export async function MatchCardView({ card, basePath }: { card: MatchCard; basePath: string }) {
  const t = await getTranslations("leaguePublic");
  const tm = await getTranslations("matchFacts");
  const tf = await getTranslations("fixtures");
  const format = await getFormatter();
  const local = await getFormat();
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "full", timeStyle: "short", timeZone: LEAGUE_TIME_ZONE });
  const teamLink = (team: { id: string; name: string }) => (
    <Link href={`${basePath}/teams/${team.id}`} className="hover:underline">
      {team.name}
    </Link>
  );
  const score =
    card.homeScore === null || card.awayScore === null || (!card.decided && card.boards.every((b) => b.result === null))
      ? "–"
      : `${local.score(card.homeScore)} : ${local.score(card.awayScore)}`;

  return (
    <article aria-labelledby="match-card-heading" data-testid="match-card">
      <p className="text-sm text-muted-foreground">
        <Link href={`${basePath}/division#match-day-${card.roundNumber}`} className="hover:underline">
          {t("matchDay", { round: card.roundNumber })}
        </Link>
      </p>
      <h2 id="match-card-heading" className="bg-h2" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "baseline" }}>
        <span>{teamLink(card.home)}</span>
        <span className="num" data-testid="match-card-score" style={{ fontSize: "1.75rem" }}>
          {score}
        </span>
        <span>{card.away ? teamLink(card.away) : tf("bye")}</span>
      </h2>
      <div className="flex flex-wrap gap-2 text-xs" style={{ marginTop: 6 }}>
        {card.report === "unconfirmed" && (
          <span className="rounded border border-amber-700 px-1 text-amber-900" data-testid="match-card-unconfirmed">
            {t("unconfirmed")}
          </span>
        )}
        {card.report === "held" && (
          <span className="rounded border px-1 text-muted-foreground" data-testid="match-card-held">
            {tf("awaitingApproval")}
          </span>
        )}
        {card.official && (
          <span className="rounded border px-1" data-testid="match-card-official">
            {t("officialScore")}
          </span>
        )}
        {/* League WTO port, phase 5 (SVW WTO § 8 (2)). */}
        {card.struck && (
          <span className="rounded border px-1 text-muted-foreground" data-testid="match-card-struck">
            {t("matchStruck")}
          </span>
        )}
        {card.withdrawalForfeit && (
          <span className="rounded border px-1" data-testid="match-card-withdrawal-forfeit">
            {t("withdrawalForfeit")}
          </span>
        )}
      </div>
      <dl className="bg-meta" style={{ marginTop: 14 }}>
        <div>
          <dt className="l">{tf("date")}</dt>
          <dd>{card.facts.at ? when(card.facts.at) : tm("noDate")}</dd>
        </div>
        {card.facts.postponed && (
          <div>
            <dt className="l">{tm("postponed")}</dt>
            <dd data-testid="match-card-postponed">
              {card.facts.postponedFrom ? tm("postponedFrom", { date: when(card.facts.postponedFrom) }) : tm("postponed")}
            </dd>
          </div>
        )}
        <div>
          <dt className="l">{tf("venue")}</dt>
          <dd>
            {card.facts.venue ? [card.facts.venue.name, card.facts.venue.address].filter(Boolean).join(", ") : "—"}
            {card.facts.central && <span className="text-muted-foreground"> ({tm("central")})</span>}
          </dd>
        </div>
        {card.home.clubName && (
          <div>
            <dt className="l">{t("homeClub")}</dt>
            <dd>{card.home.clubName}</dd>
          </div>
        )}
      </dl>
      {card.facts.clubRemark && (
        <p className="text-sm" style={{ marginTop: 10 }} data-testid="match-card-club-remark">
          <span className="font-medium">{t("clubRemark")}:</span> {card.facts.clubRemark}
        </p>
      )}

      <h3 className="bg-h3" style={{ marginTop: 18, marginBottom: 8 }}>
        {t("boardsTitle")}
      </h3>
      {card.boards.length === 0 ? (
        <div className="bg-empty" data-testid="match-card-no-boards">
          <h3>{card.away ? t("lineupsPending") : t("byeNoBoards")}</h3>
        </div>
      ) : (
        <>
          {!card.lineupsPublic && (
            <p className="text-sm text-muted-foreground" data-testid="match-card-lineups-hidden">
              {t("lineupsNotPublic")}
            </p>
          )}
          <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
            <table className="bg-table" data-testid="match-card-boards">
              <thead>
                <tr>
                  <th scope="col" className="num">{t("board")}</th>
                  <th scope="col">{card.home.name}</th>
                  <th scope="col" className="center">{t("colour")}</th>
                  <th scope="col">{card.away?.name ?? tf("bye")}</th>
                  <th scope="col" className="center">{tf("result")}</th>
                </tr>
              </thead>
              <tbody>
                {card.boards.map((b) => (
                  <tr key={b.board} data-testid="match-card-board">
                    <td className="num">{b.board}</td>
                    <td><PlayerCell player={b.home} empty={card.lineupsPublic ? t("emptySeat") : "—"} /></td>
                    <td className="center" title={b.homeColor === "white" ? t("homeWhite") : t("homeBlack")}>
                      <span aria-hidden="true">{b.homeColor === "white" ? "□" : "■"}</span>
                      <span className="sr-only">{b.homeColor === "white" ? t("homeWhite") : t("homeBlack")}</span>
                    </td>
                    <td><PlayerCell player={b.away} empty={card.lineupsPublic ? t("emptySeat") : "—"} /></td>
                    <td className="num center">
                      {b.homePoints === null || b.awayPoints === null ? (
                        "–"
                      ) : (
                        <>
                          {`${local.score(b.homePoints)} : ${local.score(b.awayPoints)}`}
                          {b.forfeit && <span className="block text-xs text-muted-foreground">{t("forfeit")}</span>}
                          {b.officialResult && b.result && (
                            <span className="block text-xs text-muted-foreground" data-testid="board-official">
                              {t("playedAs", { result: formatResult(b.result) })}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{t("colourLegend")}</p>
        </>
      )}
    </article>
  );
}
