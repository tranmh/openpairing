import { redirect } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { loadPublicPlayersOf } from "@/lib/league/public-lineup-players";
import { getTranslations } from "next-intl/server";
import { loadChromeData } from "@/lib/public/chrome-data";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { fideFlavor } from "@/lib/public/fide-flavor";
import { formatDwzWithIndex } from "@/lib/dwz/format";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("pageTitle");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return {
    title: buildPageTitle({
      page: t("tournamentPlayers"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function PublicPlayersPage({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  // One list of entrants for all stages.
  if (chrome.firstStagePath) redirect(`${chrome.firstStagePath}/players`);

  const tp = await getTranslations("player");
  const tc = await getTranslations("common");
  const tT = await getTranslations("tournament");
  const flavor = fideFlavor(tournament);

  // Inactive players stay VISIBLE (dimmed + tagged): arbiters pre-register
  // players deactivated and activate them on arrival, and the public
  // standings already show withdrawn players — hiding them only here was an
  // inconsistency.
  const rows = await db.player.findMany({
    where: { tournamentId: tournament.id },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      name: true,
      title: true,
      ratingNational: true,
      ratingInternational: true,
      dwzIndex: true,
      federation: true,
      club: true,
      startingRank: true,
      active: true,
      // The public remark only; the staff remark never leaves the dashboard.
      publicRemark: true,
    },
  });
  // A lineup division lists only the players with a publicly named board (team leagues, Phase 6 review M1).
  const visibility = await loadPublicPlayersOf(tournament);
  const players = rows.filter((p) => visibility.isPublic(tournament.id, p.id));
  const activeCount = players.filter((p) => p.active).length;
  // The remark column only when at least one player has one.
  const showRemarks = players.some((p) => p.publicRemark?.trim());

  return (
    <>
      <PublicTournamentChrome
        activeTab="players"
        basePath={basePath}
        tournament={tournament}
        currentRound={chrome.currentRound}

        roundsPlayed={chrome.roundsPlayed}
        event={chrome.event}
        editHref={chrome.editHref}
        playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
      />
      <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            marginBottom: 14,
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <h2 className="bg-h2">
            {tp("players")}{" "}
            <span className="count">
              {activeCount < players.length
                ? tp("activeOfTotal", { active: activeCount, total: players.length })
                : tp("participantCount", { count: players.length })}
            </span>
          </h2>
        </div>

        {players.length === 0 ? (
          <div className="bg-empty">
            <h3>{tp("noPlayers")}</h3>
          </div>
        ) : (
          <div
            style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}
            data-testid="players-table"
          >
            <table className="bg-table">
              <thead>
                <tr>
                  <th className="rank">{tp("sno")}</th>
                  <th className="hidden sm:table-cell print:table-cell">{tc("title")}</th>
                  <th>{tc("name")}</th>
                  <th
                    className="right"
                    // For Rapid/Blitz events the int. column holds the Standard
                    // Elo when the flavour Elo is missing — spell out the
                    // FIDE fallback chain so viewers don't read it as
                    // "flavour Elo, else DWZ".
                    title={
                      flavor === "FIDE_RAPID" || flavor === "FIDE_BLITZ"
                        ? tT("rapidBlitzRatingChainHint")
                        : undefined
                    }
                  >
                    {tT("intRatingHeaderFide", { fideType: flavor })}
                  </th>
                  <th className="right">{tp("rtgNat")}</th>
                  <th className="hidden sm:table-cell print:table-cell">{tp("fed")}</th>
                  <th className="hidden md:table-cell print:table-cell">{tc("club")}</th>
                  {showRemarks && <th data-testid="players-remark-header">{tp("remark")}</th>}
                </tr>
              </thead>
              <tbody>
                {players.map((p) => (
                  <tr key={p.id} className={p.active ? undefined : "row-withdrawn"}>
                    <td className="num">{p.startingRank}</td>
                    <td className="hidden sm:table-cell print:table-cell">
                      {p.title ? (
                        <span
                          className="bg-tag muted"
                          style={{ padding: "2px 7px", fontSize: "0.5625rem" }}
                        >
                          {p.title}
                        </span>
                      ) : (
                        ""
                      )}
                    </td>
                    <td style={{ fontWeight: 500, whiteSpace: "nowrap" }}>
                      <Link
                        href={`${basePath}/players/${p.id}`}
                        style={{ color: "inherit" }}
                      >
                        {p.name}
                      </Link>
                      {!p.active && (
                        <span
                          className="bg-tag muted"
                          style={{ padding: "2px 7px", fontSize: "0.5625rem", marginLeft: 8 }}
                        >
                          {tp("inactive")}
                        </span>
                      )}
                    </td>
                    <td className="num right">
                      {p.ratingInternational || "—"}
                    </td>
                    <td className="num right" style={{ color: "var(--bg-muted)" }}>
                      {formatDwzWithIndex(p.ratingNational, p.dwzIndex)}
                    </td>
                    <td
                      className="num hidden sm:table-cell print:table-cell"
                      style={{ color: "var(--bg-accent)", fontWeight: 600 }}
                    >
                      {p.federation ?? ""}
                    </td>
                    <td className="hidden md:table-cell print:table-cell">{p.club ?? ""}</td>
                    {showRemarks && (
                      <td style={{ minWidth: 160, whiteSpace: "normal" }}>{p.publicRemark?.trim() ?? ""}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
