/**
 * The public player statistics of a league division or season
 * (docs/plans/team-leagues.md, Phase 6): top scorers, best percentage with
 * the minimum games, best per board (one division), and the footnote of the
 * counting rules. Server component; the data is `divisionStatsView` /
 * `seasonStatsView` (src/lib/league/player-stats-view.ts).
 */
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import type { LocaleFormat } from "@/lib/locale-format";
import type { StatsLineJson, StatsListPage, StatsViewJson } from "@/lib/league/player-stats-view";

type Translator = Awaited<ReturnType<typeof getTranslations>>;

function PlayerName({ line }: { line: { name: string; title: string | null } }) {
  return (
    <>
      {line.title && <span className="font-semibold" style={{ marginRight: 4 }}>{line.title}</span>}
      {line.name}
    </>
  );
}

/** Forfeits won / drawn / lost ("+2 / −1", "+1 / =1 / −0"; review m6: a drawn forfeit is shown too). */
export function forfeitsCell(l: { forfeitWins: number; forfeitLosses: number; forfeitDraws?: number }): string {
  const draws = l.forfeitDraws ?? 0;
  if (l.forfeitWins + l.forfeitLosses + draws === 0) return "–";
  return draws > 0 ? `+${l.forfeitWins} / =${draws} / −${l.forfeitLosses}` : `+${l.forfeitWins} / −${l.forfeitLosses}`;
}

/** Previous / next of a paged season list (review m3). */
async function Pager({ page, href, testId }: { page: StatsListPage; href: (page: number) => string; testId: string }) {
  if (page.totalPages <= 1) return null;
  const tPage = await getTranslations("pagination");
  const tl = await getTranslations("leaguePublic");
  return (
    <nav aria-label={tl("listPages", { total: page.total })} className="flex items-center gap-4 text-sm print:hidden" style={{ marginTop: 8 }} data-testid={`${testId}-pager`}>
      {page.page > 1 ? (
        <Link href={href(page.page - 1)} className="hover:underline" rel="prev">
          ← {tPage("previous")}
        </Link>
      ) : (
        <span className="text-muted-foreground">← {tPage("previous")}</span>
      )}
      <span>{tPage("pageOf", { page: page.page, totalPages: page.totalPages })}</span>
      {page.page < page.totalPages ? (
        <Link href={href(page.page + 1)} className="hover:underline" rel="next">
          {tPage("next")} →
        </Link>
      ) : (
        <span className="text-muted-foreground">{tPage("next")} →</span>
      )}
    </nav>
  );
}

function LinesTable({
  lines,
  t,
  format,
  teamHref,
  testId,
  showTeams,
}: {
  lines: readonly StatsLineJson[];
  t: Translator;
  format: LocaleFormat;
  teamHref?: (team: StatsLineJson["teams"][number]) => string | null;
  testId: string;
  showTeams: boolean;
}) {
  if (lines.length === 0) {
    return (
      <div className="bg-empty" data-testid={`${testId}-empty`}>
        <h3>{t("noStats")}</h3>
      </div>
    );
  }
  return (
    <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
      <table className="bg-table" data-testid={testId}>
        <thead>
          <tr>
            <th scope="col" className="rank">{t("rank")}</th>
            <th scope="col">{t("player")}</th>
            {showTeams && <th scope="col">{t("team")}</th>}
            <th scope="col" className="right">{t("rating")}</th>
            <th scope="col" className="right" title={t("gamesName")}>{t("games")}</th>
            <th scope="col" className="right">{t("points")}</th>
            <th scope="col" className="right">%</th>
            <th scope="col" className="right" title={t("forfeitsName")}>{t("forfeits")}</th>
            <th scope="col" className="right" title={t("performanceName")}>{t("performance")}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.playerIds.join("+")} data-testid={`${testId}-row`}>
              <td className="num">{l.rank}</td>
              <th scope="row" style={{ textAlign: "start", fontWeight: 600 }}>
                <PlayerName line={l} />
              </th>
              {showTeams && (
                <td>
                  {l.teams.map((team, i) => {
                    const href = teamHref?.(team) ?? null;
                    return (
                      <span key={team.id}>
                        {i > 0 && ", "}
                        {href ? <Link href={href} className="hover:underline">{team.name}</Link> : team.name}
                      </span>
                    );
                  })}
                </td>
              )}
              <td className="num right">{l.rating > 0 ? l.rating : "–"}</td>
              <td className="num right">{l.games}</td>
              <td className="num right" style={{ fontWeight: 700 }}>
                {format.score(l.points)}
                {l.official && (
                  <sup title={t("officialMark")} className="text-muted-foreground">
                    <span aria-hidden="true">†</span>
                    <span className="sr-only">{t("officialMark")}</span>
                  </sup>
                )}
              </td>
              <td className="num right">{l.percentage === null ? "–" : format.number(l.percentage, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td>
              <td className="num right">{forfeitsCell(l)}</td>
              <td className="num right">{l.performance ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export async function StatsTables({
  stats,
  teamHref,
  scope,
  pageHref,
}: {
  stats: (StatsViewJson | Omit<StatsViewJson, "perBoard">) & { pages?: { topScorers: StatsListPage; bestPercentage: StatsListPage } };
  teamHref?: (team: StatsLineJson["teams"][number]) => string | null;
  /** "division": with best per board; "season" / "club": across divisions. */
  scope: "division" | "season" | "club";
  /** A paged season list: the address of a list's page (review m3). */
  pageHref?: (list: "topScorers" | "bestPercentage", page: number) => string;
}) {
  const t = await getTranslations("leaguePublic");
  const format = await getFormat();
  const perBoard = "perBoard" in stats ? stats.perBoard : [];
  return (
    <div data-testid="league-stats">
      <section aria-labelledby="top-scorers-heading" style={{ marginBottom: 24 }}>
        <h2 id="top-scorers-heading" className="bg-h2" style={{ marginBottom: 10 }}>
          {t("topScorers")}
        </h2>
        <LinesTable lines={stats.topScorers} t={t} format={format} teamHref={teamHref} testId="top-scorers" showTeams />
        {stats.pages && pageHref && <Pager page={stats.pages.topScorers} href={(p) => pageHref("topScorers", p)} testId="top-scorers" />}
      </section>
      <section aria-labelledby="best-percentage-heading" style={{ marginBottom: 24 }}>
        <h2 id="best-percentage-heading" className="bg-h2" style={{ marginBottom: 4 }}>
          {t("bestPercentage")}
        </h2>
        <p className="text-sm text-muted-foreground" style={{ marginBottom: 10 }} data-testid="min-games">
          {stats.minGamesSet
            ? t("minGamesSet", { count: stats.minGames })
            : t("minGamesDefault", { count: stats.minGames, rounds: stats.roundsCounted })}
        </p>
        <LinesTable lines={stats.bestPercentage} t={t} format={format} teamHref={teamHref} testId="best-percentage" showTeams />
        {stats.pages && pageHref && <Pager page={stats.pages.bestPercentage} href={(p) => pageHref("bestPercentage", p)} testId="best-percentage" />}
      </section>
      {scope === "division" && (
        <section aria-labelledby="per-board-heading" style={{ marginBottom: 24 }}>
          <h2 id="per-board-heading" className="bg-h2" style={{ marginBottom: 10 }}>
            {t("bestPerBoard")}
          </h2>
          {perBoard.every((b) => b.entries.length === 0) ? (
            <div className="bg-empty" data-testid="per-board-empty">
              <h3>{t("noStats")}</h3>
            </div>
          ) : (
            <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
              <table className="bg-table" data-testid="per-board">
                <thead>
                  <tr>
                    <th scope="col" className="num">{t("board")}</th>
                    <th scope="col">{t("player")}</th>
                    <th scope="col">{t("team")}</th>
                    <th scope="col" className="right">{t("games")}</th>
                    <th scope="col" className="right">{t("points")}</th>
                    <th scope="col" className="right">%</th>
                  </tr>
                </thead>
                <tbody>
                  {perBoard.flatMap((b) =>
                    b.entries
                      .filter((e) => e.rank === 1)
                      .map((e) => (
                        <tr key={`${b.board}-${e.playerId}`} data-testid="per-board-row">
                          <td className="num">{b.board}</td>
                          <th scope="row" style={{ textAlign: "start", fontWeight: 600 }}>
                            <PlayerName line={e} />
                          </th>
                          <td>{e.teamName}</td>
                          <td className="num right">{e.games}</td>
                          <td className="num right">{format.score(e.points)}</td>
                          <td className="num right">{format.number(e.percentage, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td>
                        </tr>
                      )),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <div className="text-xs text-muted-foreground" data-testid="stats-footnote">
        <p className="font-medium">{t("statsRulesTitle")}</p>
        <ul className="list-inside list-disc">
          <li>{t("statsRuleGames")}</li>
          <li>{t("statsRuleForfeits")}</li>
          <li>{t("statsRuleByes")}</li>
          <li>{t("statsRulePerformance")}</li>
          <li>{t("statsRuleOfficial")}</li>
          {stats.struckBoards > 0 && <li>{t("statsRuleStruck")}</li>}
          {scope !== "division" && <li>{t("statsRuleSeason")}</li>}
          <li>{t("statsRuleReleased")}</li>
        </ul>
      </div>
    </div>
  );
}
