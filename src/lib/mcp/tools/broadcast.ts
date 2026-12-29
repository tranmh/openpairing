// Live-broadcast MCP tools (docs/plans/mcp-full-surface.md B3 "Broadcast"),
// profile `full`. Wrap /api/tournaments/{id}/broadcast/** (see
// src/lib/broadcast/CLAUDE.md): sources (PGN URL polling, LiveChess, manual
// PGN upload), ingested games and the manual game ↔ pairing match. Result tags
// in ingested games are only *suggestions* (ResultSubmission queue), never
// applied to pairings. The venue-relay `broadcast/ingest` route is excluded
// (ingest-token auth, B5).
//
// Destructive (scope.ts): delete_broadcast_source.

import { z } from "zod";
import {
  broadcastManualMatchSchema,
  broadcastRelayIngestSchema,
  broadcastSourceSchema,
  broadcastSourceUpdateSchema,
  broadcastTestConnectionSchema,
} from "@/lib/validations/broadcast";
import { ApiCallError, type CallApiOptions } from "../api-client";
import { fill, qs } from "../http";
import { apiErrorResult, apiResult } from "../result";
import { defineTool, type McpContext, type ToolDefinition } from "../types";

const T = "/api/tournaments/{id}";
const SOURCES = `${T}/broadcast/sources`;
const SOURCE = `${T}/broadcast/sources/{sourceId}`;
const GAMES = `${T}/broadcast/games`;
const GAME_MATCH = `${T}/broadcast/games/{gameId}/match`;
const TEST_CONNECTION = `${T}/broadcast/test-connection`;
const UPLOAD = `${T}/broadcast/upload`;

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

const tournamentId = z.string().trim().min(1).describe("Tournament id");
const sourceId = z.string().trim().min(1).describe("Broadcast source id from list_broadcast_sources");
const gameId = z.string().trim().min(1).describe("Broadcast game id from list_broadcast_games");

/** Filename / MIME of the multipart part built from `{ pgn }`. */
export const PGN_UPLOAD_FIELD = "file";
const PGN_UPLOAD_FILENAME = "upload.pgn";
const PGN_MIME = "application/x-chess-pgn";

type ApiReq = Omit<CallApiOptions, "auth" | "locale" | "clientIp" | "signal">;

async function call(ctx: McpContext, req: ApiReq) {
  try {
    return apiResult(await ctx.callApi(req), { restPath: req.path, restMethod: req.method });
  } catch (err) {
    if (err instanceof ApiCallError) return apiErrorResult(err);
    throw err;
  }
}

/** `{ id }` for the `{id}` placeholder plus any other path params from args. */
function pathOf(template: string, args: { tournamentId: string } & Record<string, unknown>): string {
  return fill(template, { ...args, id: args.tournamentId });
}

/** Request body: the args minus the path parameters. */
function bodyOf<A extends Record<string, unknown>>(args: A, ...pathKeys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (k === "tournamentId" || pathKeys.includes(k) || v === undefined) continue;
    out[k] = v;
  }
  return out;
}

// safeExtend keeps the per-kind URL refinements of broadcastSourceSchema.
const createSourceInput = broadcastSourceSchema.safeExtend({ tournamentId });
const updateSourceInput = broadcastSourceUpdateSchema.extend({ tournamentId, sourceId });
const matchGameInput = broadcastManualMatchSchema.extend({ tournamentId, gameId });
const testConnectionInput = broadcastTestConnectionSchema.extend({ tournamentId });

type TournamentArgs = { tournamentId: string };
type SourceArgs = TournamentArgs & { sourceId: string };

export const tools: ToolDefinition[] = [
  defineTool({
    name: "list_broadcast_sources",
    title: "List broadcast sources",
    description:
      "Live-broadcast sources of a tournament (PGN_URL polling, LIVECHESS, PGN_UPLOAD): kind, status (ACTIVE/PAUSED/ERROR), url, pollSeconds, round scope, board mapping, suggestResults, last poll/error. Any tournament type. Read-only.",
    group: "broadcast",
    profile: "full",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: SOURCES }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs, ctx) => call(ctx, { method: "GET", path: pathOf(SOURCES, args) }),
  }),
  defineTool({
    name: "create_broadcast_source",
    title: "Create broadcast source",
    description:
      "Add a broadcast source: PGN_URL (http(s) URL polled every pollSeconds) or LIVECHESS (ws:// address or host:port; the response carries the venue-relay ingest token ONCE). roundId null = whole tournament. suggestResults routes result tags to the result-submission queue. Any type.",
    group: "broadcast",
    profile: "full",
    tier: "write",
    inputSchema: createSourceInput,
    rest: [{ method: "POST", path: SOURCES }],
    annotations: { ...WRITE, openWorldHint: true },
    handler: async (args: TournamentArgs & z.infer<typeof broadcastSourceSchema>, ctx) =>
      call(ctx, { method: "POST", path: pathOf(SOURCES, args), body: bodyOf(args) }),
  }),
  defineTool({
    name: "update_broadcast_source",
    title: "Update broadcast source",
    description:
      "Change a broadcast source (only the given fields): url, pollSeconds, roundId, boardMapping {offset, manual}, suggestResults, or status ACTIVE/PAUSED to resume/pause polling (ACTIVE clears the last error).",
    group: "broadcast",
    profile: "full",
    tier: "write",
    inputSchema: updateSourceInput,
    rest: [{ method: "PATCH", path: SOURCE }],
    annotations: { ...WRITE, idempotentHint: true },
    handler: async (args: SourceArgs & z.infer<typeof broadcastSourceUpdateSchema>, ctx) =>
      call(ctx, { method: "PATCH", path: pathOf(SOURCE, args), body: bodyOf(args, "sourceId") }),
  }),
  defineTool({
    name: "delete_broadcast_source",
    title: "Delete broadcast source",
    description:
      "DESTRUCTIVE: delete a broadcast source together with all games ingested from it. Pairings and entered results are not touched.",
    group: "broadcast",
    profile: "full",
    tier: "destructive",
    inputSchema: { tournamentId, sourceId },
    rest: [{ method: "DELETE", path: SOURCE }],
    annotations: DESTRUCTIVE,
    handler: async (args: SourceArgs, ctx) => call(ctx, { method: "DELETE", path: pathOf(SOURCE, args) }),
  }),
  defineTool({
    name: "list_broadcast_games",
    title: "List broadcast games",
    description:
      "Ingested broadcast games (optionally for one round by its round id): status (UNMATCHED/LIVE/FINISHED), moves, result tag, venue board, clocks, White/Black names and the linked pairingId/boardPairingId. Use match_broadcast_game for UNMATCHED games. Read-only.",
    group: "broadcast",
    profile: "full",
    tier: "read",
    inputSchema: {
      tournamentId,
      roundId: z.string().trim().min(1).optional().describe("Round id (not number) to filter by"),
    },
    rest: [{ method: "GET", path: GAMES }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs & { roundId?: string }, ctx) =>
      call(ctx, { method: "GET", path: pathOf(GAMES, args), query: qs({ roundId: args.roundId }) }),
  }),
  defineTool({
    name: "match_broadcast_game",
    title: "Match broadcast game",
    description:
      "Link an ingested game to a pairing of the same round: pairingId (individual types) or boardPairingId (team types), never both; both null clears the link. The arbiter link is sticky across re-ingests. 409 when the pairing is already linked.",
    group: "broadcast",
    profile: "full",
    tier: "write",
    inputSchema: matchGameInput,
    rest: [{ method: "POST", path: GAME_MATCH }],
    annotations: { ...WRITE, idempotentHint: true },
    handler: async (args: TournamentArgs & { gameId: string } & z.infer<typeof broadcastManualMatchSchema>, ctx) =>
      call(ctx, { method: "POST", path: pathOf(GAME_MATCH, args), body: bodyOf(args, "gameId") }),
  }),
  defineTool({
    name: "test_broadcast_connection",
    title: "Test broadcast connection",
    description:
      "Try to reach a DGT LiveChess address (ws(s):// URL or host:port, 5 s timeout) without saving anything; returns the connection result. Rate-limited.",
    group: "broadcast",
    profile: "full",
    tier: "write",
    inputSchema: testConnectionInput,
    rest: [{ method: "POST", path: TEST_CONNECTION }],
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: true },
    handler: async (args: TournamentArgs & { url: string }, ctx) =>
      call(ctx, { method: "POST", path: pathOf(TEST_CONNECTION, args), body: { url: args.url } }),
  }),
  defineTool({
    name: "upload_broadcast_pgn",
    title: "Upload broadcast PGN",
    description:
      "Ingest PGN text (one or more games, ≤ 2 MB) into the tournament's PGN_UPLOAD source (created on first upload). Re-upload replaces: games missing from the new file are removed. Games are matched to pairings by Board tag / names. Returns the ingest summary.",
    group: "broadcast",
    profile: "full",
    tier: "write",
    inputSchema: { tournamentId, pgn: broadcastRelayIngestSchema.shape.pgn.describe("PGN text") },
    rest: [{ method: "POST", path: UPLOAD }],
    annotations: WRITE,
    handler: async (args: TournamentArgs & { pgn: string }, ctx) =>
      call(ctx, {
        method: "POST",
        path: pathOf(UPLOAD, args),
        files: [
          {
            field: PGN_UPLOAD_FIELD,
            filename: PGN_UPLOAD_FILENAME,
            contentType: PGN_MIME,
            base64: Buffer.from(args.pgn, "utf8").toString("base64"),
          },
        ],
      }),
  }),
];
