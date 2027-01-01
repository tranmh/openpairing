/**
 * The public Ligenplan of a league season (docs/plans/team-leagues.md,
 * Phase 6): the published divisions by level as a tree, each with its
 * leader, the rounds its table counts, its next match day, and where its
 * promoted / relegated teams go. Server component; the data is
 * `loadSeasonHub` (src/lib/league/season-hub-load.ts).
 */
import Link from "next/link";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { leagueGuideFor } from "@/app/help/leagues/guide-content";
import type { HubDivisionSummary } from "@/lib/league/season-hub";
import type { LigenplanNode } from "@/lib/league/season";
import { LEAGUE_TIME_ZONE } from "@/lib/league/match-facts";

type Translator = Awaited<ReturnType<typeof getTranslations>>;
type Formatter = Awaited<ReturnType<typeof getFormatter>>;

function divisionHref(key: string) {
  return `/public/tournaments/${key}/division`;
}

function Node({ node, t, format }: { node: LigenplanNode<HubDivisionSummary>; t: Translator; format: Formatter }) {
  const d = node.division;
  return (
    <li data-testid="ligenplan-division" data-level={d.leagueLevel ?? undefined}>
      <div style={{ padding: "6px 0" }}>
        <Link href={divisionHref(d.key)} className="font-semibold hover:underline">
          {d.name}
        </Link>
        {d.leagueLevel !== null && <span className="text-muted-foreground" style={{ marginLeft: 6, fontSize: "0.75rem" }}>{t("level", { level: d.leagueLevel })}</span>}
        <div className="text-sm text-muted-foreground" style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px" }}>
          {d.tableWhere === "groups" || d.tableWhere === "stages" ? (
            <span data-testid="ligenplan-leader">
              <Link href={`/public/tournaments/${d.key}`} className="hover:underline">
                {d.tableWhere === "groups" ? t("tableInGroupsShort") : t("tableInStagesShort")}
              </Link>
            </span>
          ) : (
            <span data-testid="ligenplan-leader">
              {d.leaders.length > 0 ? t("leader", { teams: d.leaders.map((l) => l.name).join(", ") }) : t("noLeader")}
            </span>
          )}
          <span data-testid="ligenplan-rounds">{t("roundsPlayed", { played: d.roundsCounted, total: d.totalRounds })}</span>
          <span data-testid="ligenplan-next">
            {d.nextMatchDay
              ? t("nextMatchDay", { date: format.dateTime(new Date(d.nextMatchDay), { dateStyle: "medium", timeZone: LEAGUE_TIME_ZONE }) })
              : t("noNextMatchDay")}
          </span>
          {d.promotionTo && (
            <span data-testid="ligenplan-promotion">
              ▲ {t("promotionTo", { count: d.promotionSlots ?? 0 })}{" "}
              <Link href={divisionHref(d.promotionTo.key)} className="hover:underline">
                {d.promotionTo.name}
              </Link>
            </span>
          )}
          {d.relegationTo.length > 0 && (
            <span data-testid="ligenplan-relegation">
              ▼ {t("relegationTo", { count: d.relegationSlots ?? 0 })}{" "}
              {d.relegationTo.map((c, i) => (
                <span key={c.id}>
                  {i > 0 && ", "}
                  <Link href={divisionHref(c.key)} className="hover:underline">
                    {c.name}
                  </Link>
                </span>
              ))}
            </span>
          )}
        </div>
      </div>
      {node.children.length > 0 && (
        <ul style={{ marginLeft: 20, borderLeft: "1px solid var(--bg-rule)", paddingLeft: 12 }}>
          {node.children.map((c) => (
            <Node key={c.division.id} node={c} t={t} format={format} />
          ))}
        </ul>
      )}
    </li>
  );
}

export async function SeasonLigenplan({ tree, statisticsHref }: { tree: LigenplanNode<HubDivisionSummary>[]; statisticsHref: string }) {
  if (tree.length === 0) return null;
  const t = await getTranslations("leaguePublic");
  const format = await getFormatter();
  const { guide } = leagueGuideFor(await getLocale());
  return (
    <section className="mx-auto max-w-6xl" style={{ padding: "0 32px 24px" }} aria-labelledby="season-ligenplan" data-testid="season-ligenplan">
      <h2 id="season-ligenplan" className="bg-h2" style={{ marginBottom: 10 }}>
        {t("ligenplanTitle")}
      </h2>
      <ul>
        {tree.map((n) => (
          <Node key={n.division.id} node={n} t={t} format={format} />
        ))}
      </ul>
      <p className="text-sm print:hidden" style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 16 }}>
        <Link href={statisticsHref} className="hover:underline" data-testid="season-statistics-link">
          {t("seasonStatisticsLink")}
        </Link>
        <Link href="/help/leagues" className="hover:underline" data-testid="league-guide-link">
          {guide.title}
        </Link>
      </p>
    </section>
  );
}
