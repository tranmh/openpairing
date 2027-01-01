import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { GameForm } from "@/components/league/rating/game-form";
import { GameList, type GameItem } from "@/components/league/rating/game-list";
import { rankMembers } from "@/lib/club-rating/elo";
import { allowedActions, type GameViewer } from "@/lib/club-rating/game-rules";
import { gameFactsOf, loadClubGames, loadClubRatings, type ClubGameRow } from "@/lib/club-rating/load";
import { leagueDay } from "@/lib/league/league-time";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPaginationState } from "@/lib/pagination/pagination-state";
import { ClubHeader } from "@/components/league/club-area/club-header";
import { clubPageAccess } from "../_access";

const PAGE_SIZE = 25;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("clubRating");
  return { title: buildPageTitle({ page: t("title") }) };
}

function gameItem(game: ClubGameRow, viewer: GameViewer): GameItem {
  return {
    id: game.id,
    mode: game.mode,
    result: game.result as GameItem["result"],
    day: game.playedAt.toISOString().slice(0, 10),
    status: game.status,
    disputeReason: game.disputeReason,
    revision: game.revision,
    white: { id: game.whiteMember.id, name: game.whiteMember.name },
    black: { id: game.blackMember.id, name: game.blackMember.name },
    actions: [...allowedActions(gameFactsOf(game), viewer)],
  };
}

/** A club's own rating (docs/plans/club-rating.md): the ranking, and the games outside tournaments. */
export default async function ClubRatingPage({ params, searchParams }: { params: Promise<{ clubId: string }>; searchParams: Promise<{ page?: string }> }) {
  const { clubId } = await params;
  const { page: pageParam } = await searchParams;
  const access = await clubPageAccess(clubId, "/rating");
  const { member, isAdmin } = access;
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  const [{ config, members, ratings }, games] = await Promise.all([loadClubRatings(clubId), loadClubGames(clubId, { skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE })]);
  const t = await getTranslations("clubRating");
  const tp = await getTranslations("pagination");
  const tc = await getTranslations("common");
  const ts = await getTranslations("standings");
  const tm = await getTranslations("timeControlType");
  const active = members.filter((m) => m.active);
  const viewer = { memberId: member?.id ?? null, isAdmin };
  const today = leagueDay(new Date());
  const pages = getPaginationState(page, PAGE_SIZE, games.total);

  return (
    <ContentWrapper>
      <ClubHeader access={access} active="rating" />
      {active.length === 0 && <p className="mb-4 text-sm text-muted-foreground">{t("noMembers")}</p>}
      {active.length > 0 &&
        [...ratings].map(([scope, table]) => (
          <section key={scope} className="bg-form-card" aria-labelledby={`rating-${scope}`} data-testid={`club-ranking-${scope}`}>
            <h2 id={`rating-${scope}`}>
              {t("ranking")}: {scope === "ALL" ? t("allModes") : tm(scope)}
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="w-12 py-1 pr-2 font-normal">{ts("rank")}</th>
                    <th className="py-1 pr-2 font-normal">{tc("name")}</th>
                    <th className="py-1 pr-2 text-right font-normal">Elo</th>
                    <th className="py-1 pr-2 text-right font-normal">{ts("games")}</th>
                    <th className="py-1 text-right font-normal">{t("winDrawLoss")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rankMembers(table, active).map((r) => (
                    <tr key={r.memberId} className="border-b last:border-0" style={r.memberId === member?.id ? { background: "var(--bg-accent-lo)" } : undefined}>
                      <td className="py-1 pr-2">{r.rank ?? "–"}</td>
                      <td className="py-1 pr-2">
                        <Link href={`/league/my/clubs/${clubId}/rating/members/${r.memberId}`} className="font-medium hover:underline">
                          {r.name}
                        </Link>
                      </td>
                      <td className="py-1 pr-2 text-right font-semibold">{Math.round(r.rating)}</td>
                      <td className="py-1 pr-2 text-right">{r.games}</td>
                      <td className="py-1 text-right whitespace-nowrap">
                        {r.wins} / {r.draws} / {r.losses}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      {member && (
        <section className="bg-form-card" aria-labelledby="enter-game">
          <h2 id="enter-game">{t("enterGame")}</h2>
          <GameForm clubId={clubId} today={today} confirmation={config.gameConfirmation} opponents={active.filter((m) => m.id !== member.id).map(({ id, name }) => ({ id, name }))} />
        </section>
      )}
      {games.open.length > 0 && (
        <section className="bg-form-card" aria-labelledby="open-games">
          <h2 id="open-games">{t("openGames")}</h2>
          <GameList clubId={clubId} today={today} games={games.open.map((g) => gameItem(g, viewer))} testId="club-games-open" />
        </section>
      )}
      <section className="bg-form-card" aria-labelledby="settled-games">
        <h2 id="settled-games">{t("memberGames")}</h2>
        {games.total === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noGames")}</p>
        ) : (
          <GameList clubId={clubId} today={today} games={games.settled.map((g) => gameItem(g, viewer))} testId="club-games-settled" />
        )}
        {pages.totalPages > 1 && (
          <nav className="mt-3 flex items-center justify-between text-sm">
            {page > 1 ? <Link href={`?page=${page - 1}`}>← {tp("previous")}</Link> : <span />}
            <span className="text-muted-foreground">{tp("pageOf", { page, totalPages: pages.totalPages })}</span>
            {page < pages.totalPages ? <Link href={`?page=${page + 1}`}>{tp("next")} →</Link> : <span />}
          </nav>
        )}
      </section>
    </ContentWrapper>
  );
}
