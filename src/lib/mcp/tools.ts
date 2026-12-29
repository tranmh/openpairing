/**
 * Bodies of the seven DB-direct public MCP tools; the ToolDefinitions that
 * wrap them live in `./tools/public.ts` (see `docs/mcp-endpoint.md`). Kept
 * transport-free so they're unit-testable without spinning up the MCP SDK.
 *
 * Every function here is read-only, unauthenticated, and only ever returns
 * data that is already public via `src/app/api/public/**` — no email/user
 * tables, no tournament-owner-only fields. This mirrors the read surface of
 * the retired `portal64gomcp` Go service (see docs/plans/portal64-legacy-dwz-migration.md
 * WP5); its cache-admin/health-admin tools are intentionally dropped since
 * this process has no separate cache to administer.
 */

import { z } from "zod";
import { db } from "@/lib/db";
import { searchDwzLocal, type DwzSearchPlayer } from "@/lib/rating-lists/dwz-search";
import { loadRatingHistory } from "@/lib/profile/rating-history";

// ─── Shared limit clamping ──────────────────────────────────────────────
// All list-shaped tools cap at 50 and default to 10 — same ballpark as the
// public DWZ search route's MAX_LIMIT, but tighter by default since an MCP
// client (an LLM) tends to over-ask and doesn't need pagination UX.
const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 10;

// The [1, 50] bound itself is enforced by `limitSchema` below (rejected, not
// silently clamped, so a caller sending an out-of-range value gets a clear
// validation error); this only supplies the default when `limit` is omitted.
function clampLimit(limit: number | undefined): number {
  return limit ?? DEFAULT_LIMIT;
}

const limitSchema = z.number().int().min(1).max(MAX_LIMIT).optional();

// ─── Rate limiting ──────────────────────────────────────────────────────
// Moved to ./rate-limit.ts (token-keyed buckets for authenticated calls);
// re-exported here so existing imports keep working.
export { enforceMcpRateLimit, McpRateLimitError, type McpHeaders } from "./rate-limit";

// ─── 1. search_players ──────────────────────────────────────────────────

export const searchPlayersInputShape = {
  query: z.string().trim().min(2, "query must be at least 2 characters"),
  limit: limitSchema,
};
export const SearchPlayersInput = z.object(searchPlayersInputShape);
export type SearchPlayersInput = z.infer<typeof SearchPlayersInput>;

export interface McpPlayerResult {
  source: "current" | "legacy";
  id: string;
  name: string;
  pkz: string | null;
  fideId: string | null;
  dwz: number | null;
  club: string | null;
}

export interface SearchPlayersResult {
  players: McpPlayerResult[];
  total: number;
  legacyFallbackUsed: boolean;
}

function currentToMcpPlayer(p: DwzSearchPlayer): McpPlayerResult {
  return {
    source: "current",
    id: p.id,
    name: p.name,
    pkz: p.pkz,
    fideId: p.fideId,
    dwz: p.dwz,
    club: p.club || null,
  };
}

/**
 * Merged player search: current rating-list data first (reuses the same
 * `searchDwzLocal` the public `/api/public/dwz/search` route uses), then —
 * only when current hits are thin — a trivial `LegacyPerson` name ILIKE
 * fallback so pre-2013 persons who never re-registered are still findable.
 * The legacy fallback carries no rating (LegacyPerson has none; ratings live
 * on LegacyDwzEvaluation per-tournament, out of scope for a name search).
 */
export async function searchPlayers(input: SearchPlayersInput): Promise<SearchPlayersResult> {
  const parsed = SearchPlayersInput.parse(input);
  const limit = clampLimit(parsed.limit);

  const current = await searchDwzLocal(parsed.query, { limit, offset: 0 });
  const currentPlayers = (current?.players ?? []).map(currentToMcpPlayer);

  let legacyFallbackUsed = false;
  const remaining = limit - currentPlayers.length;
  let legacyPlayers: McpPlayerResult[] = [];
  if (remaining > 0) {
    const hasWildcard = parsed.query.startsWith("*");
    const term = (hasWildcard ? parsed.query.slice(1) : parsed.query).trim();
    if (term.length >= 2) {
      const legacyRows = await db.legacyPerson.findMany({
        where: { name: { contains: term, mode: "insensitive" } },
        take: remaining,
        orderBy: { name: "asc" },
      });
      legacyFallbackUsed = legacyRows.length > 0;
      legacyPlayers = legacyRows.map((row) => ({
        source: "legacy" as const,
        id: row.id,
        name: row.name,
        pkz: row.pkz,
        fideId: row.fideId,
        dwz: null,
        club: null,
      }));
    }
  }

  const players = [...currentPlayers, ...legacyPlayers];
  return {
    players,
    total: (current?.total ?? 0) + legacyPlayers.length,
    legacyFallbackUsed,
  };
}

// ─── 2. get_player_rating_history ───────────────────────────────────────

// Raw shape (both optional) exported separately for the MCP tool's
// `inputSchema` — the SDK's JSON-schema-for-clients conversion wants a plain
// ZodRawShape. The "at least one of pkz/fideId" rule is enforced by the
// `.refine` below, applied when the implementation parses its input.
export const getPlayerRatingHistoryInputShape = {
  pkz: z.string().trim().min(1).optional(),
  fideId: z.string().trim().min(1).optional(),
};
export const GetPlayerRatingHistoryInput = z
  .object(getPlayerRatingHistoryInputShape)
  .refine((v) => Boolean(v.pkz || v.fideId), {
    message: "one of pkz or fideId is required",
  });
export type GetPlayerRatingHistoryInput = z.infer<typeof GetPlayerRatingHistoryInput>;

export interface McpRatingHistoryPoint {
  observedAt: Date;
  rating: number;
  dwzIndex: number | null;
  /** Which series this point belongs to — needed once DWZ + FIDE_* are merged. */
  ratingType: "DWZ" | "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ";
}

/**
 * Chronological rating-history series for a player, merged across DWZ and all
 * three FIDE rating types (a player may have both). Reuses
 * `src/lib/profile/rating-history.ts` (`loadRatingHistory`), which itself
 * reuses `buildRatingHistorySeries` from `src/lib/dwz/rating-history-series.ts`.
 */
export async function getPlayerRatingHistory(
  input: GetPlayerRatingHistoryInput,
): Promise<McpRatingHistoryPoint[]> {
  const parsed = GetPlayerRatingHistoryInput.parse(input);
  const byType = await loadRatingHistory({
    pkz: parsed.pkz ?? null,
    fideId: parsed.fideId ?? null,
  });

  const points: McpRatingHistoryPoint[] = [];
  for (const ratingType of ["DWZ", "FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const) {
    for (const p of byType[ratingType]) {
      points.push({
        observedAt: p.observedAt,
        rating: p.rating,
        dwzIndex: p.dwzIndex,
        ratingType,
      });
    }
  }
  points.sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime());
  return points;
}

// ─── 3. search_clubs ─────────────────────────────────────────────────────

export const searchClubsInputShape = {
  query: z.string().trim().min(2, "query must be at least 2 characters"),
  limit: limitSchema,
};
export const SearchClubsInput = z.object(searchClubsInputShape);
export type SearchClubsInput = z.infer<typeof SearchClubsInput>;

export interface McpClubSummary {
  name: string;
  clubKey: string;
  zps: string | null;
  lvCode: string | null;
  avgDwz: number | null;
  topDwz: number | null;
  memberCount: number;
}

export async function searchClubs(input: SearchClubsInput): Promise<{ clubs: McpClubSummary[] }> {
  const parsed = SearchClubsInput.parse(input);
  const limit = clampLimit(parsed.limit);

  const clubs = await db.club.findMany({
    where: {
      OR: [
        { name: { contains: parsed.query, mode: "insensitive" } },
        { clubKey: { contains: parsed.query, mode: "insensitive" } },
      ],
    },
    orderBy: { name: "asc" },
    take: limit,
    select: {
      name: true,
      clubKey: true,
      zps: true,
      lvCode: true,
      avgDwz: true,
      topDwz: true,
      memberCount: true,
    },
  });

  return { clubs };
}

// ─── 4. get_club_profile ────────────────────────────────────────────────

export const getClubProfileInputShape = {
  clubKey: z.string().trim().min(1, "clubKey is required"),
};
export const GetClubProfileInput = z.object(getClubProfileInputShape);
export type GetClubProfileInput = z.infer<typeof GetClubProfileInput>;

export interface McpClubTopPlayer {
  name: string;
  fideId: string | null;
  pkz: string | null;
  dwz: number | null;
}

export interface McpClubProfile {
  club: McpClubSummary & { slug: string; federation: string | null; city: string | null; state: string | null };
  topPlayers: McpClubTopPlayer[];
}

const CLUB_TOP_PLAYERS_LIMIT = 10;

/** One Club plus its top-`memberCount`-ranked players (via RankingEntry.clubSlug). */
export async function getClubProfile(input: GetClubProfileInput): Promise<McpClubProfile | null> {
  const parsed = GetClubProfileInput.parse(input);

  const club = await db.club.findUnique({
    where: { clubKey: parsed.clubKey },
    select: {
      slug: true,
      name: true,
      clubKey: true,
      federation: true,
      city: true,
      state: true,
      zps: true,
      lvCode: true,
      avgDwz: true,
      topDwz: true,
      memberCount: true,
    },
  });
  if (!club) return null;

  const topPlayers = await db.rankingEntry.findMany({
    where: { clubSlug: club.slug, active: true },
    orderBy: { dwz: { sort: "desc", nulls: "last" } },
    take: CLUB_TOP_PLAYERS_LIMIT,
    select: { name: true, fideId: true, pkz: true, dwz: true },
  });

  return { club, topPlayers };
}

// ─── 5. search_legacy_tournaments ───────────────────────────────────────

export const searchLegacyTournamentsInputShape = {
  query: z.string().trim().min(1).optional(),
  vkz: z.string().trim().min(1).optional(),
  year: z.number().int().min(1900).max(2100).optional(),
  limit: limitSchema,
};
export const SearchLegacyTournamentsInput = z.object(searchLegacyTournamentsInputShape);
export type SearchLegacyTournamentsInput = z.infer<typeof SearchLegacyTournamentsInput>;

export interface McpLegacyTournamentSummary {
  legacyId: number;
  tcode: string | null;
  name: string;
  organisationVkz: string | null;
  rounds: number | null;
  finishedOn: Date | null;
  computedOn: Date | null;
}

export async function searchLegacyTournaments(
  input: SearchLegacyTournamentsInput,
): Promise<{ tournaments: McpLegacyTournamentSummary[] }> {
  const parsed = SearchLegacyTournamentsInput.parse(input);
  const limit = clampLimit(parsed.limit);

  const where: Record<string, unknown> = {};
  if (parsed.query) {
    where.name = { contains: parsed.query, mode: "insensitive" };
  }
  if (parsed.vkz) {
    where.organisationVkz = parsed.vkz;
  }
  if (parsed.year !== undefined) {
    where.finishedOn = {
      gte: new Date(Date.UTC(parsed.year, 0, 1)),
      lt: new Date(Date.UTC(parsed.year + 1, 0, 1)),
    };
  }

  const tournaments = await db.legacyDwzTournament.findMany({
    where,
    orderBy: { finishedOn: { sort: "desc", nulls: "last" } },
    take: limit,
    select: {
      legacyId: true,
      tcode: true,
      name: true,
      organisationVkz: true,
      rounds: true,
      finishedOn: true,
      computedOn: true,
    },
  });

  return { tournaments };
}

// ─── 6. get_legacy_tournament ────────────────────────────────────────────

export const getLegacyTournamentInputShape = {
  legacyId: z.number().int(),
};
export const GetLegacyTournamentInput = z.object(getLegacyTournamentInputShape);
export type GetLegacyTournamentInput = z.infer<typeof GetLegacyTournamentInput>;

export interface McpLegacyEvaluation {
  pkz: string;
  dwzOld: number;
  dwzNew: number;
  games: number;
  points: number;
}

export interface McpLegacyTournamentDetail {
  tournament: McpLegacyTournamentSummary;
  evaluations: McpLegacyEvaluation[];
  evaluationsTruncated: boolean;
}

const LEGACY_EVALUATIONS_CAP = 500;

export async function getLegacyTournament(
  input: GetLegacyTournamentInput,
): Promise<McpLegacyTournamentDetail | null> {
  const parsed = GetLegacyTournamentInput.parse(input);

  const tournament = await db.legacyDwzTournament.findUnique({
    where: { legacyId: parsed.legacyId },
    select: {
      legacyId: true,
      tcode: true,
      name: true,
      organisationVkz: true,
      rounds: true,
      finishedOn: true,
      computedOn: true,
    },
  });
  if (!tournament) return null;

  // Fetch one row over the cap to detect truncation without a second count query.
  const rows = await db.legacyDwzEvaluation.findMany({
    where: { tournament: { legacyId: parsed.legacyId } },
    orderBy: { pkz: "asc" },
    take: LEGACY_EVALUATIONS_CAP + 1,
    select: { pkz: true, dwzOld: true, dwzNew: true, games: true, points: true },
  });

  const evaluationsTruncated = rows.length > LEGACY_EVALUATIONS_CAP;
  const evaluations = evaluationsTruncated ? rows.slice(0, LEGACY_EVALUATIONS_CAP) : rows;

  return { tournament, evaluations, evaluationsTruncated };
}

// ─── 7. get_health ───────────────────────────────────────────────────────

export interface McpHealth {
  ok: true;
  time: string;
  counts: {
    ratingLists: number;
    rankingEntries: number;
    legacyTournaments: number;
  };
}

export async function getHealth(): Promise<McpHealth> {
  const [ratingLists, rankingEntries, legacyTournaments] = await Promise.all([
    db.ratingList.count(),
    db.rankingEntry.count(),
    db.legacyDwzTournament.count(),
  ]);

  return {
    ok: true,
    time: new Date().toISOString(),
    counts: { ratingLists, rankingEntries, legacyTournaments },
  };
}
