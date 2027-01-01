import { db } from "@/lib/db";
import { encounterConfigOf } from "@/lib/encounter/config";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { DEFAULT_KIOSK_CONFIG, parseKioskConfig, type KioskConfig } from "@/lib/kiosk/parse-config";
import { loadIsLeagueDivision } from "@/lib/league/played-matches-load";
import {
  getStandingsSnapshot,
  getPairingsSnapshot,
  getLatestResultsSnapshot,
  getCrosstableSnapshot,
  getKoBracketSnapshot,
  getMatchDaySnapshot,
  loadMatchDayRoundNumber,
} from "@/lib/kiosk/snapshots";
import { getBroadcastSnapshot } from "@/lib/broadcast/snapshots";
import { KioskShell, type KioskInitialSnapshots } from "@/components/kiosk/kiosk-shell";

export const dynamic = "force-dynamic";

/**
 * The match day view is a league division's (team leagues, Phase 6 item 8):
 * for any other tournament the token is dropped (no empty screen in the
 * rotation; no views left: the default ones). Without the token nothing is
 * read.
 */
async function withoutUnsupportedViews(
  config: KioskConfig,
  tournament: { type: string; isMatch: boolean; eventId: string | null; remoteLeagueSeason?: boolean | null },
): Promise<KioskConfig> {
  if (tournament.isMatch) return matchViews(config);
  if (!config.views.some((v) => v.kind === "builtin" && v.token === "matchday")) return config;
  if (await loadIsLeagueDivision(tournament)) return config;
  const views = config.views.filter((v) => !(v.kind === "builtin" && v.token === "matchday"));
  return { ...config, views: views.length > 0 ? views : DEFAULT_KIOSK_CONFIG.views };
}

/** A 1-against-1 match has no table: the match itself is shown in place of one (docs/plans/match-formats.md). */
function matchViews(config: KioskConfig): KioskConfig {
  const isTable = (v: KioskConfig["views"][number]) => v.kind === "builtin" && ["standings", "team-standings", "crosstable", "ko-bracket", "matchday"].includes(v.token);
  const first = config.views.findIndex(isTable);
  const views = config.views.filter((v, i) => !isTable(v) || i === first);
  return { ...config, views: views.map((v) => (isTable(v) ? { ...v, kind: "builtin" as const, token: "ko-bracket" as const } : v)) };
}

export default async function KioskPage({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slugOrId } = await params;
  const tournament = await resolvePublicTournament(slugOrId);
  const sp = await searchParams;
  const config = await withoutUnsupportedViews(parseKioskConfig(sp), tournament);

  const initial: KioskInitialSnapshots = {};
  for (const v of config.views) {
    if (v.kind !== "builtin") continue;
    try {
      switch (v.token) {
        case "standings":
          initial.standings = await getStandingsSnapshot(tournament.id);
          break;
        case "team-standings":
          initial["team-standings"] = await getStandingsSnapshot(tournament.id);
          break;
        case "pairings":
          initial.pairings = await getPairingsSnapshot(tournament.id);
          break;
        case "latest":
          initial.latest = await getLatestResultsSnapshot(tournament.id);
          break;
        case "crosstable":
          initial.crosstable = await getCrosstableSnapshot(tournament.id);
          break;
        case "ko-bracket":
          initial["ko-bracket"] = await getKoBracketSnapshot(tournament.id);
          break;
        case "games":
          initial.games = await getBroadcastSnapshot(tournament.id);
          break;
        case "matchday":
          initial.matchday = await getMatchDaySnapshot(tournament.id);
          break;
      }
    } catch (e) {
      // Don't block the kiosk on a single bad view; shell will retry by polling.
      console.error(`Failed to load initial snapshot for ${v.token}:`, e);
    }
  }

  // A league division: the round the match-day view shows (Phase 6 review m2).
  const matchDayRound = (await loadIsLeagueDivision(tournament)) ? await loadMatchDayRoundNumber(tournament.id) : null;
  const currentRound = matchDayRound !== null ? { roundNumber: matchDayRound } : await db.round.findFirst({
    where: {
      tournamentId: tournament.id,
      status: { in: ["PAIRED", "IN_PROGRESS"] },
    },
    orderBy: { roundNumber: "desc" },
    select: { roundNumber: true },
  });
  const fallbackRound = currentRound
    ? currentRound.roundNumber
    : (
        await db.round.findFirst({
          where: { tournamentId: tournament.id, status: "COMPLETED" },
          orderBy: { roundNumber: "desc" },
          select: { roundNumber: true },
        })
      )?.roundNumber ?? null;

  return (
    <KioskShell
      tournament={{
        id: tournament.id,
        publicSlug: tournament.publicSlug,
        name: tournament.name,
        type: tournament.type,
        currentRoundNumber: fallbackRound,
        chess960: tournament.chess960,
        onlinePlay: tournament.onlinePlay,
        encounters: encounterConfigOf(tournament) !== null,
      }}
      config={config}
      initialSnapshots={initial}
    />
  );
}
