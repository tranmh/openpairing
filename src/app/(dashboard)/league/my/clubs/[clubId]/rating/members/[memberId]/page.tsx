import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { RatingChart } from "@/components/league/rating/rating-chart";
import { changeLabel, SCORE_LABEL } from "@/components/league/rating/rating-logic";
import { loadClubRatings } from "@/lib/club-rating/load";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { clubPageAccess } from "../../../_access";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("clubRating");
  return { title: buildPageTitle({ page: t("history") }) };
}

/** A member's rating after every counting game: one chart and table per rating of the club. */
export default async function MemberRatingPage({ params }: { params: Promise<{ clubId: string; memberId: string }> }) {
  const { clubId, memberId } = await params;
  const { club } = await clubPageAccess(clubId, `/rating/members/${memberId}`);
  const { config, members, ratings } = await loadClubRatings(clubId);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const name = names.get(memberId);
  if (!name) notFound();
  const t = await getTranslations("clubRating");
  const tc = await getTranslations("common");
  const tp = await getTranslations("player");
  const tm = await getTranslations("timeControlType");
  const format = await getFormatter();
  const tables = [...ratings].map(([scope, table]) => ({ scope, ...table.get(memberId)! })).filter((r) => r.games > 0);

  return (
    <ContentWrapper>
      <p className="mb-2 text-sm">
        <Link href={`/league/my/clubs/${clubId}/rating`} className="hover:underline">
          ← {t("title")}: {club.name}
        </Link>
      </p>
      <h1 className="mb-6 text-2xl font-bold">
        {t("history")}: {name}
      </h1>
      {tables.length === 0 && <p className="text-sm text-muted-foreground">{t("noGames")}</p>}
      {tables.map(({ scope, rating, history }) => {
        const label = scope === "ALL" ? t("allModes") : tm(scope);
        const opponent = (id: string) => names.get(id) ?? "–";
        return (
          <section key={scope} className="bg-form-card" aria-labelledby={`history-${scope}`}>
            <h2 id={`history-${scope}`}>
              {label}: {Math.round(rating)}
            </h2>
            <RatingChart
              title={`${t("history")}: ${name}, ${label}`}
              points={[
                { rating: config.startRating, day: null, label: t("startRating") },
                ...history.map((s) => ({ rating: s.after, day: s.day, label: `${SCORE_LABEL[s.score]} – ${opponent(s.opponentId)}` })),
              ]}
            />
            <div className="mt-4 max-h-96 overflow-auto">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    {[tc("date"), tp("opponent"), tp("color"), tc("result")].map((h) => (
                      <th key={h} className="py-1 pr-2 font-normal">
                        {h}
                      </th>
                    ))}
                    <th className="py-1 pr-2 text-right font-normal">+/−</th>
                    <th className="py-1 text-right font-normal">Elo</th>
                  </tr>
                </thead>
                <tbody>
                  {[...history].reverse().map((s) => (
                    <tr key={s.gameId} className="border-b last:border-0">
                      <td className="py-1 pr-2 whitespace-nowrap">
                        {format.dateTime(new Date(`${s.day}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" })}
                      </td>
                      <td className="py-1 pr-2">
                        {opponent(s.opponentId)} ({Math.round(s.opponentRating)})
                        {(s.event || scope === "ALL") && (
                          <div className="text-xs text-muted-foreground">{[s.event, scope === "ALL" ? tm(s.mode) : null].filter(Boolean).join(" · ")}</div>
                        )}
                      </td>
                      <td className="py-1 pr-2">{tc(s.colour === "WHITE" ? "white" : "black")}</td>
                      <td className="py-1 pr-2">{SCORE_LABEL[s.score]}</td>
                      <td className="py-1 pr-2 text-right">{changeLabel(s.before, s.after)}</td>
                      <td className="py-1 text-right font-semibold">{Math.round(s.after)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </ContentWrapper>
  );
}
