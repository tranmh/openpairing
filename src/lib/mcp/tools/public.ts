// Public MCP tools (docs/plans/mcp-full-surface.md B3 "Public"), tier `public`.
//
// The first seven are the original DB-direct tools; their bodies stay in
// ../tools.ts (unit-tested there) and are wrapped here. The rest reach the
// public REST routes under /api/public/** through the anonymous loopback
// `ctx.callApi`, so rate limits, published-tournament filtering and response
// shapes stay identical to the website. `register_for_tournament` is
// deliberately absent (portal flow that sends email; B5).

import { z } from "zod";
import { AuditActorKind, AuditSeverity, TournamentType, TournamentStatus } from "@/generated/prisma/enums";
import { isTeamTournament } from "@/lib/tournament-types";
import { CLUB_SORTS } from "@/lib/clubs/directory-query";
import { ageAdjustedQuerySchema } from "@/lib/validations/age-adjusted-query";
import { clubTalentPipelineQuerySchema } from "@/lib/validations/club-talent-pipeline-query";
import { milestoneQuerySchema } from "@/lib/validations/milestone-query";
import { moversQuerySchema } from "@/lib/validations/movers-query";
import { percentileMapQuerySchema } from "@/lib/validations/percentile-map-query";
import { perfGapQuerySchema } from "@/lib/validations/perf-gap-query";
import { rankingQuerySchema } from "@/lib/validations/ranking-query";
import { talentQuerySchema } from "@/lib/validations/talent-query";
import {
  getClubProfile,
  getClubProfileInputShape,
  getHealth,
  getLegacyTournament,
  getLegacyTournamentInputShape,
  getPlayerRatingHistory,
  getPlayerRatingHistoryInputShape,
  GetPlayerRatingHistoryInput,
  searchClubs,
  searchClubsInputShape,
  searchLegacyTournaments,
  searchLegacyTournamentsInputShape,
  searchPlayers,
  searchPlayersInputShape,
} from "../tools";
import { fill, qs, type QueryValue } from "../http";
import { apiResult, errorResult, fileResult, jsonResult, textResult, base64ByteLength, MCP_MAX_FILE_BYTES } from "../result";
import { trimStandings } from "../trim";
import { defineTool, type McpContext, type ToolDefinition } from "../types";

const P = "/api/public/tournaments/{slugOrId}";
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

const slugOrId = z
  .string()
  .trim()
  .min(1)
  .describe("Tournament public slug or id (as in /public/tournaments/<slugOrId>)");
const roundArg = z.number().int().min(1).optional().describe("Round number; omit for the current round");
const verbose = z.boolean().optional().describe("Return the raw REST body instead of the compact form");

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Strip the public-JSON envelope boilerplate (format/version/generatedAt), keep identity + data. */
export function unwrapEnvelope(json: unknown): unknown {
  if (!isObj(json) || json.format !== "openpairing-tournament-json") return json;
  return { tournament: json.tournament, section: json.section, data: json.data };
}

function trimPublicTournamentRow(t: unknown): unknown {
  if (!isObj(t)) return t;
  const keys = [
    "id",
    "name",
    "type",
    "status",
    "publicSlug",
    "location",
    "dateFrom",
    "dateTo",
    "rounds",
    "playerCount",
    "registrationOpen",
    "registrationDeadline",
    "timeControlType",
    "federation",
    "organizer",
  ];
  const out: Obj = {};
  for (const k of keys) if (t[k] !== undefined && t[k] !== null) out[k] = t[k];
  if (isObj(t.event)) out.event = t.event.publicSlug ?? t.event.id;
  return out;
}

function trimPublicTournamentPage(json: unknown): unknown {
  if (!isObj(json) || !Array.isArray(json.items)) return json;
  return { ...json, items: json.items.map(trimPublicTournamentRow) };
}

function getJson(ctx: McpContext, path: string, query?: Record<string, QueryValue>) {
  return ctx.callApi({ method: "GET", path, ...(query ? { query: qs(query) } : {}) });
}

// ─── Migrated DB-direct tools ───────────────────────────────────────────

const dbDirect: ToolDefinition[] = [
  defineTool({
    name: "search_players",
    title: "Search players",
    description:
      "Search the merged current DWZ/FIDE rating-list data for players by name, FIDE id, national id, or PKZ. " +
      "Falls back to a legacy (pre-2013) person-name search when current hits are thin.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: searchPlayersInputShape,
    rest: [],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof searchPlayersInputShape>>) =>
      jsonResult(await searchPlayers(args)),
  }),
  defineTool({
    name: "get_player_rating_history",
    title: "Get player rating history",
    description:
      "Chronological rating-history series (DWZ + FIDE standard/rapid/blitz) for one player, identified by pkz or fideId.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: getPlayerRatingHistoryInputShape,
    rest: [],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof getPlayerRatingHistoryInputShape>>) =>
      jsonResult(await getPlayerRatingHistory(GetPlayerRatingHistoryInput.parse(args))),
  }),
  defineTool({
    name: "search_clubs",
    title: "Search clubs",
    description: "Search clubs by name or club key. Returns rating aggregates and member counts.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: searchClubsInputShape,
    rest: [],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof searchClubsInputShape>>) =>
      jsonResult(await searchClubs(args)),
  }),
  defineTool({
    name: "get_club_profile",
    title: "Get club profile",
    description: "One club's profile plus its top active players by DWZ.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: getClubProfileInputShape,
    rest: [],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof getClubProfileInputShape>>) =>
      jsonResult(await getClubProfile(args)),
  }),
  defineTool({
    name: "search_legacy_tournaments",
    title: "Search legacy DWZ tournaments",
    description:
      "Search the archived (pre-2026) Portal64 DWZ-evaluated tournaments by name, organising club (vkz), and/or finish year.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: searchLegacyTournamentsInputShape,
    rest: [],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof searchLegacyTournamentsInputShape>>) =>
      jsonResult(await searchLegacyTournaments(args)),
  }),
  defineTool({
    name: "get_legacy_tournament",
    title: "Get legacy DWZ tournament",
    description: "One archived tournament plus its per-player DWZ evaluations (capped at 500 rows).",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: getLegacyTournamentInputShape,
    rest: [],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof getLegacyTournamentInputShape>>) =>
      jsonResult(await getLegacyTournament(args)),
  }),
  defineTool({
    name: "get_health",
    title: "Get health",
    description: "Cheap liveness probe with row counts for the main data tables.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: {},
    rest: [],
    annotations: READ_ONLY,
    handler: async () => jsonResult(await getHealth()),
  }),
];

// ─── Public tournament views (REST) ─────────────────────────────────────

const tournamentListShape = {
  q: z.string().trim().max(200).optional().describe("Free text over name, location, organizer"),
  type: z.array(z.enum(TournamentType)).optional(),
  status: z.array(z.enum(TournamentStatus)).optional(),
  dateFrom: z.string().optional().describe("ISO date; tournaments starting on/after"),
  dateTo: z.string().optional().describe("ISO date; tournaments starting on/before"),
  sort: z.enum(["date_desc", "date_asc", "size_desc", "name_asc"]).optional(),
  page: z.number().int().min(1).max(10_000).optional(),
  pageSize: z.number().int().min(1).max(60).optional(),
};
type TournamentListArgs = z.infer<z.ZodObject<typeof tournamentListShape>>;

function tournamentListQuery(args: TournamentListArgs): Record<string, QueryValue> {
  return {
    q: args.q,
    type: args.type?.length ? args.type.join(",") : undefined,
    status: args.status?.length ? args.status.join(",") : undefined,
    dateFrom: args.dateFrom,
    dateTo: args.dateTo,
    sort: args.sort,
    page: args.page,
    pageSize: args.pageSize,
  };
}

const tournamentViews: ToolDefinition[] = [
  defineTool({
    name: "list_public_tournaments",
    title: "List public tournaments",
    description:
      "Search published tournaments of all seven types (filter by text, type, status, start-date range; sorted, paginated ≤60/page). Read-only; returns compact rows plus facet counts.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { ...tournamentListShape, verbose },
    rest: [{ method: "GET", path: "/api/public/tournaments" }],
    annotations: READ_ONLY,
    handler: async (args: TournamentListArgs & { verbose?: boolean }, ctx) =>
      apiResult(await getJson(ctx, "/api/public/tournaments", tournamentListQuery(args)), {
        trim: args.verbose ? undefined : trimPublicTournamentPage,
      }),
  }),
  defineTool({
    name: "get_public_tournament",
    title: "Get public tournament",
    description:
      "Public overview of a published tournament (any type): metadata such as type, status, dates, time control, organizer. `full: true` returns the whole bundle (players, schedule, standings, pairings, crosstable or bracket) and can be large.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: {
      slugOrId,
      full: z.boolean().optional().describe("Return the full tournament bundle instead of the overview"),
    },
    rest: [
      { method: "GET", path: `${P}/info.json` },
      { method: "GET", path: `${P}/tournament.json` },
    ],
    annotations: READ_ONLY,
    handler: async (args: { slugOrId: string; full?: boolean }, ctx) =>
      apiResult(
        await getJson(ctx, fill(args.full ? `${P}/tournament.json` : `${P}/info.json`, args)),
        { trim: unwrapEnvelope },
      ),
  }),
  defineTool({
    name: "get_public_standings",
    title: "Get public standings",
    description:
      "Public standings of a published tournament. Picks the team table (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM) or the individual one (SWISS, ROUND_ROBIN, WAM groups, KNOCKOUT) from the tournament type. A grouped round-robin stage answers variant 'grouped' (one table per group in groups[]). Optional round cut-off and category (individual only).",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: {
      slugOrId,
      round: z.number().int().min(1).optional().describe("Standings after this round; omit for current"),
      category: z.string().trim().min(1).optional().describe("Category id filter (individual tournaments)"),
      verbose,
    },
    rest: [
      { method: "GET", path: `${P}/info.json` },
      { method: "GET", path: `${P}/snapshot/standings` },
      { method: "GET", path: `${P}/snapshot/team-standings` },
    ],
    annotations: READ_ONLY,
    handler: async (
      args: { slugOrId: string; round?: number; category?: string; verbose?: boolean },
      ctx,
    ) => {
      const info = await getJson(ctx, fill(`${P}/info.json`, args));
      if (!info.ok || info.bodyKind !== "json") return apiResult(info);
      const envelope = info.json as { tournament?: { type?: string } };
      const type = envelope.tournament?.type ?? "";
      const team = isTeamTournament(type);
      const res = team
        ? await getJson(ctx, fill(`${P}/snapshot/team-standings`, args), { round: args.round })
        : await getJson(ctx, fill(`${P}/snapshot/standings`, args), {
            round: args.round,
            category: args.category,
          });
      return apiResult(res, { trim: args.verbose ? undefined : trimStandings });
    },
  }),
  defineTool({
    name: "get_public_pairings",
    title: "Get public pairings",
    description:
      "Public pairings and results of one round of a published tournament (individual boards, WAM groups, or team matches with boards). Omit `round` for the active/latest round.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { slugOrId, round: roundArg },
    rest: [{ method: "GET", path: `${P}/pairings.json` }],
    annotations: READ_ONLY,
    handler: async (args: { slugOrId: string; round?: number }, ctx) =>
      apiResult(await getJson(ctx, fill(`${P}/pairings.json`, args), { round: args.round }), {
        trim: unwrapEnvelope,
      }),
  }),
  defineTool({
    name: "get_public_crosstable",
    title: "Get public crosstable",
    description:
      "Public crosstable of a published SWISS, ROUND_ROBIN, WAM, SWISS_TEAM or RR_TEAM tournament. A grouped round-robin stage answers variant 'grouped' (one crosstable per group in groups[]). Knockout types have a bracket instead (404 here; use get_public_bracket).",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { slugOrId },
    rest: [{ method: "GET", path: `${P}/crosstable.json` }],
    annotations: READ_ONLY,
    handler: async (args: { slugOrId: string }, ctx) =>
      apiResult(await getJson(ctx, fill(`${P}/crosstable.json`, args)), { trim: unwrapEnvelope }),
  }),
  defineTool({
    name: "get_public_bracket",
    title: "Get public bracket",
    description:
      "Public knockout bracket (KNOCKOUT single/double elimination, KNOCKOUT_TEAM) with every round's matches and results. Non-knockout types return 404.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { slugOrId },
    rest: [{ method: "GET", path: `${P}/bracket.json` }],
    annotations: READ_ONLY,
    handler: async (args: { slugOrId: string }, ctx) =>
      apiResult(await getJson(ctx, fill(`${P}/bracket.json`, args)), { trim: unwrapEnvelope }),
  }),
  defineTool({
    name: "get_public_players",
    title: "Get public players",
    description:
      "Public participant list of a published tournament (any type): starting rank, name, title, ratings, federation, club, active flag.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { slugOrId },
    rest: [{ method: "GET", path: `${P}/players.json` }],
    annotations: READ_ONLY,
    handler: async (args: { slugOrId: string }, ctx) =>
      apiResult(await getJson(ctx, fill(`${P}/players.json`, args)), { trim: unwrapEnvelope }),
  }),
  defineTool({
    name: "get_public_player",
    title: "Get public player",
    description:
      "One participant of a published tournament with their round-by-round games and results. Get playerId from get_public_players.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { slugOrId, playerId: z.string().trim().min(1) },
    rest: [{ method: "GET", path: `${P}/players/{playerId}/player.json` }],
    annotations: READ_ONLY,
    handler: async (args: { slugOrId: string; playerId: string }, ctx) =>
      apiResult(await getJson(ctx, fill(`${P}/players/{playerId}/player.json`, args)), {
        trim: unwrapEnvelope,
      }),
  }),
  defineTool({
    name: "get_public_schedule",
    title: "Get public schedule",
    description: "Per-round schedule of a published tournament (any type): round status merged with scheduled date/time.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { slugOrId },
    rest: [{ method: "GET", path: `${P}/schedule.json` }],
    annotations: READ_ONLY,
    handler: async (args: { slugOrId: string }, ctx) =>
      apiResult(await getJson(ctx, fill(`${P}/schedule.json`, args)), { trim: unwrapEnvelope }),
  }),
  defineTool({
    name: "get_public_games_pgn",
    title: "Get public games (PGN)",
    description:
      "PGN text of all broadcast games of a published tournament (individual and team types), optionally one round. Empty when no games were broadcast.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { slugOrId, round: z.number().int().min(1).optional().describe("Only this round") },
    rest: [{ method: "GET", path: `${P}/games.pgn` }],
    annotations: READ_ONLY,
    handler: async (args: { slugOrId: string; round?: number }, ctx) => {
      const path = fill(`${P}/games.pgn`, args);
      const res = await getJson(ctx, path, { round: args.round });
      if (res.ok && res.bodyKind === "binary") {
        if (base64ByteLength(res.base64) > MCP_MAX_FILE_BYTES) {
          return fileResult({
            base64: res.base64,
            mimeType: "application/x-chess-pgn",
            filename: res.filename ?? "games.pgn",
            restPath: path,
          });
        }
        return textResult(Buffer.from(res.base64, "base64").toString("utf8"), "application/x-chess-pgn");
      }
      if (res.ok && res.bodyKind === "empty") return textResult("", "application/x-chess-pgn");
      return apiResult(res, { restPath: path });
    },
  }),
  defineTool({
    name: "get_public_audit",
    title: "Get public audit log",
    description:
      "Public (redacted) audit trail of a published tournament: result changes, pairings, status changes. Filter by severity/actor/entity/date; cursor-paginated (≤100 per page, pass nextCursor back).",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: {
      slugOrId,
      severity: z.array(z.enum(AuditSeverity)).optional(),
      actorKind: z.array(z.enum(AuditActorKind)).optional(),
      entityType: z.string().trim().min(1).optional(),
      entityId: z.string().trim().min(1).optional(),
      from: z.string().optional().describe("ISO date-time lower bound"),
      to: z.string().optional().describe("ISO date-time upper bound"),
      cursor: z.string().optional().describe("nextCursor from the previous page"),
      limit: z.number().int().min(1).max(100).optional(),
    },
    rest: [{ method: "GET", path: `${P}/audit` }],
    annotations: READ_ONLY,
    handler: async (
      args: {
        slugOrId: string;
        severity?: string[];
        actorKind?: string[];
        entityType?: string;
        entityId?: string;
        from?: string;
        to?: string;
        cursor?: string;
        limit?: number;
      },
      ctx,
    ) =>
      apiResult(
        await getJson(ctx, fill(`${P}/audit`, args), {
          severity: args.severity?.length ? args.severity.join(",") : undefined,
          actorKind: args.actorKind?.length ? args.actorKind.join(",") : undefined,
          entityType: args.entityType,
          entityId: args.entityId,
          from: args.from,
          to: args.to,
          cursor: args.cursor,
          limit: args.limit,
        }),
      ),
  }),
  defineTool({
    name: "get_public_event",
    title: "Get public event",
    description:
      "A public event (festival grouping several tournaments) by slug or id, with its tournaments (type, status, dates, player counts).",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { slug: z.string().trim().min(1).describe("Event public slug or id") },
    rest: [{ method: "GET", path: "/api/public/events/{slug}" }],
    annotations: READ_ONLY,
    handler: async (args: { slug: string }, ctx) =>
      apiResult(await getJson(ctx, fill("/api/public/events/{slug}", args))),
  }),
  defineTool({
    name: "get_arbiter_profile",
    title: "Get arbiter profile",
    description:
      "Public arbiter profile by slug or id: aggregate stats (tournaments hosted, players, games, federations, years) plus one page of their published tournaments with optional filters.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: {
      slugOrId: z.string().trim().min(1).describe("Arbiter public slug or user id"),
      ...tournamentListShape,
    },
    rest: [
      { method: "GET", path: "/api/public/arbiters/{slugOrId}/stats" },
      { method: "GET", path: "/api/public/arbiters/{slugOrId}/tournaments" },
    ],
    annotations: READ_ONLY,
    handler: async (args: TournamentListArgs & { slugOrId: string }, ctx) => {
      const stats = await getJson(ctx, fill("/api/public/arbiters/{slugOrId}/stats", args));
      if (!stats.ok || stats.bodyKind !== "json") return apiResult(stats);
      const list = await getJson(
        ctx,
        fill("/api/public/arbiters/{slugOrId}/tournaments", args),
        tournamentListQuery(args),
      );
      if (!list.ok || list.bodyKind !== "json") return apiResult(list);
      return jsonResult({ stats: stats.json, tournaments: trimPublicTournamentPage(list.json) });
    },
  }),
];

// ─── Ranking datasets ───────────────────────────────────────────────────

const RANKING_DATASETS = {
  rankings: { path: "/api/public/players/rankings.json", schema: rankingQuerySchema },
  talents: { path: "/api/public/players/talents.json", schema: talentQuerySchema },
  talent_index: { path: "/api/public/players/talent-index.json", schema: ageAdjustedQuerySchema },
  milestones: { path: "/api/public/players/milestones.json", schema: milestoneQuerySchema },
  movers: { path: "/api/public/players/movers.json", schema: moversQuerySchema },
  percentile_map: { path: "/api/public/players/percentile-map.json", schema: percentileMapQuerySchema },
  perf_gap: { path: "/api/public/players/perf-gap.json", schema: perfGapQuerySchema },
  club_talent_pipeline: {
    path: "/api/public/clubs/talent-pipeline.json",
    schema: clubTalentPipelineQuerySchema,
  },
} as const;
type RankingDataset = keyof typeof RANKING_DATASETS;
const RANKING_DATASET_NAMES = Object.keys(RANKING_DATASETS) as [RankingDataset, ...RankingDataset[]];

const rankingQueryDescription =
  "Dataset filters as query params (validated with the dataset's schema). Allowed keys: " +
  RANKING_DATASET_NAMES.map(
    (d) => `${d}: ${Object.keys(RANKING_DATASETS[d].schema.shape).join(",")}`,
  ).join("; ");

type QueryScalar = string | number | boolean;

const rankingDataset = defineTool({
  name: "get_ranking_dataset",
  title: "Get ranking dataset",
  description:
    "Public rating-list leaderboards: rankings (DWZ/FIDE top lists), talents, talent_index (age-adjusted), milestones, movers, percentile_map, perf_gap, club_talent_pipeline. Filters go in `query`; unknown keys or values are rejected.",
  group: "public",
  profile: "lean",
  tier: "public",
  inputSchema: {
    dataset: z.enum(RANKING_DATASET_NAMES),
    query: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional()
      .describe(rankingQueryDescription),
  },
  rest: RANKING_DATASET_NAMES.map((d) => ({ method: "GET" as const, path: RANKING_DATASETS[d].path })),
  annotations: READ_ONLY,
  handler: async (args: { dataset: RankingDataset; query?: Record<string, QueryScalar> }, ctx) => {
    const { path, schema } = RANKING_DATASETS[args.dataset];
    const raw = args.query ?? {};
    const allowed = Object.keys(schema.shape);
    const unknown = Object.keys(raw).filter((k) => !allowed.includes(k));
    if (unknown.length > 0) {
      return errorResult(
        `Unknown query key(s) for dataset "${args.dataset}": ${unknown.join(", ")}. Allowed: ${allowed.join(", ")}`,
        { code: "invalidQuery", unknown, allowed },
      );
    }
    const asStrings: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      // `false` is every boolean param's default; omitting it avoids the
      // z.coerce.boolean() trap where the string "false" coerces to true.
      if (v === false) continue;
      asStrings[k] = String(v);
    }
    const parsed = schema.safeParse(asStrings);
    if (!parsed.success) {
      return errorResult(`Invalid query for dataset "${args.dataset}": ${parsed.error.message}`, {
        code: "invalidQuery",
        details: parsed.error.issues,
      });
    }
    return apiResult(await getJson(ctx, path, asStrings));
  },
});

// ─── Clubs, feeds, legacy archive ───────────────────────────────────────

const PUBLIC_FEEDS = {
  stats: "/api/public/stats",
  activity: "/api/public/activity",
  highlights: "/api/public/highlights",
  leaderboards: "/api/public/leaderboards",
  live_standings: "/api/public/live-standings",
} as const;
type PublicFeed = keyof typeof PUBLIC_FEEDS;
const PUBLIC_FEED_NAMES = Object.keys(PUBLIC_FEEDS) as [PublicFeed, ...PublicFeed[]];

const misc: ToolDefinition[] = [
  defineTool({
    name: "list_public_clubs",
    title: "List public clubs",
    description:
      "Public club directory: filter by name, postcode prefix or city; sort by members or average rating; paginated (≤100 per page).",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: {
      q: z.string().trim().max(200).optional().describe("Club name contains"),
      postalCode: z.string().trim().max(10).optional().describe("Postcode prefix"),
      city: z.string().trim().max(120).optional(),
      sort: z.enum(CLUB_SORTS).optional(),
      page: z.number().int().min(1).max(10_000).optional(),
      pageSize: z.number().int().min(1).max(100).optional(),
    },
    rest: [{ method: "GET", path: "/api/public/clubs" }],
    annotations: READ_ONLY,
    handler: async (
      args: { q?: string; postalCode?: string; city?: string; sort?: string; page?: number; pageSize?: number },
      ctx,
    ) => apiResult(await getJson(ctx, "/api/public/clubs", { ...args })),
  }),
  defineTool({
    name: "get_public_feed",
    title: "Get public feed",
    description:
      "Site-wide public feeds: stats (platform totals), activity (recent tournaments/results), highlights, leaderboards, live_standings (tournaments in progress).",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { feed: z.enum(PUBLIC_FEED_NAMES) },
    rest: PUBLIC_FEED_NAMES.map((f) => ({ method: "GET" as const, path: PUBLIC_FEEDS[f] })),
    annotations: READ_ONLY,
    handler: async (args: { feed: PublicFeed }, ctx) => apiResult(await getJson(ctx, PUBLIC_FEEDS[args.feed])),
  }),
  defineTool({
    name: "get_legacy_player",
    title: "Get legacy DWZ player",
    description:
      "Historical DWZ archive person by PKZ: master data, full per-tournament DWZ evaluation career, club-membership periods and archived game count.",
    group: "public",
    profile: "lean",
    tier: "public",
    inputSchema: { pkz: z.string().trim().min(1).describe("DSB person key (PKZ)") },
    rest: [{ method: "GET", path: "/api/public/dwz-archive/players/{pkz}" }],
    annotations: READ_ONLY,
    handler: async (args: { pkz: string }, ctx) =>
      apiResult(await getJson(ctx, fill("/api/public/dwz-archive/players/{pkz}", args))),
  }),
];

export const tools: ToolDefinition[] = [...dbDirect, ...tournamentViews, rankingDataset, ...misc];
