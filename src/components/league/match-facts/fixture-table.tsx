import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import type { FixtureJson } from "@/lib/league/fixtures";
import { LEAGUE_TIME_ZONE } from "@/lib/league/match-facts";

/**
 * A fixture list as a table (docs/plans/team-leagues.md, Phase 3): date,
 * division and round, home, away, result, venue; a postponed match says so
 * in words. Server component (the public fixture pages).
 */
export async function FixtureTable({
  fixtures,
  showDivision,
  hrefForRound,
  hrefForMatch,
  hrefForTeam,
}: {
  fixtures: readonly FixtureJson[];
  showDivision: boolean;
  hrefForRound: (f: FixtureJson) => string;
  /** Phase 6: a match's result links to its public match card (absent: plain text, as before). */
  hrefForMatch?: (f: FixtureJson) => string;
  /** Phase 6: a team's name links to its public team page (absent: plain text, as before). */
  hrefForTeam?: (teamId: string, f: FixtureJson) => string;
}) {
  const t = await getTranslations("fixtures");
  const tm = await getTranslations("matchFacts");
  const format = await getFormatter();
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", timeZone: LEAGUE_TIME_ZONE });
  if (fixtures.length === 0) {
    return (
      <div className="bg-empty">
        <h3>{t("none")}</h3>
      </div>
    );
  }
  return (
    <table className="bg-table" data-testid="fixture-table">
      <thead>
        <tr>
          <th>{t("date")}</th>
          {showDivision && <th>{t("division")}</th>}
          <th className="num">{t("round")}</th>
          <th>{t("home")}</th>
          <th>{t("away")}</th>
          <th className="num center">{t("result")}</th>
          <th>{t("venue")}</th>
        </tr>
      </thead>
      <tbody>
        {fixtures.map((f) => (
          <tr key={f.teamPairingId} data-testid="fixture-row">
            <td>
              {f.facts.at ? when(f.facts.at) : tm("noDate")}
              {f.facts.postponed && (
                <span className="ml-2 rounded border border-amber-600 px-1 text-xs font-medium" data-testid="fixture-postponed">
                  {f.facts.postponedFrom ? tm("postponedFrom", { date: when(f.facts.postponedFrom) }) : tm("postponed")}
                </span>
              )}
            </td>
            {showDivision && <td>{f.tournamentName}</td>}
            <td className="num">
              <Link href={hrefForRound(f)} className="hover:underline">
                {f.roundNumber}
              </Link>
            </td>
            <td>{hrefForTeam ? <Link href={hrefForTeam(f.home.id, f)} className="hover:underline">{f.home.name}</Link> : f.home.name}</td>
            <td>
              {f.away ? (
                hrefForTeam ? <Link href={hrefForTeam(f.away.id, f)} className="hover:underline">{f.away.name}</Link> : f.away.name
              ) : (
                t("bye")
              )}
            </td>
            <td className="num center">
              {f.away && f.decided && f.unconfirmed ? (
                <>
                  {`${f.homeScore} : ${f.awayScore}`}
                  <span className="block text-xs text-muted-foreground" data-testid="fixture-unconfirmed">
                    {t("unconfirmed")}
                  </span>
                </>
              ) : f.away && f.decided ? (
                hrefForMatch ? (
                  <Link href={hrefForMatch(f)} className="hover:underline" data-testid="fixture-match-link">
                    {`${f.homeScore} : ${f.awayScore}`}
                  </Link>
                ) : (
                  `${f.homeScore} : ${f.awayScore}`
                )
              ) : f.awaitingApproval ? (
                <span className="text-xs text-muted-foreground" data-testid="fixture-awaiting-approval">
                  {t("awaitingApproval")}
                </span>
              ) : f.away && hrefForMatch ? (
                <Link href={hrefForMatch(f)} className="hover:underline" data-testid="fixture-match-link" aria-label={t("openMatchCard")}>
                  –
                </Link>
              ) : (
                "–"
              )}
            </td>
            <td>
              {f.facts.venue ? [f.facts.venue.name, f.facts.venue.address].filter(Boolean).join(", ") : "—"}
              {f.facts.central && <span className="text-muted-foreground"> ({tm("central")})</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Subscribe (webcal://) and download links of a calendar feed. */
export async function CalendarLinks({ path, baseUrl }: { path: string; baseUrl: string }) {
  const t = await getTranslations("fixtures");
  const webcal = `${baseUrl.replace(/^https?:/, "webcal:")}${path}`;
  return (
    <span className="inline-flex flex-wrap gap-3 text-sm" data-testid="calendar-links">
      <a href={webcal} className="hover:underline" data-testid="calendar-subscribe">
        {t("subscribe")}
      </a>
      <a href={path} className="hover:underline" download data-testid="calendar-download">
        {t("download")}
      </a>
    </span>
  );
}
