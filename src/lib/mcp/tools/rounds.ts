// Round / pairing / result / standings MCP tools (docs/plans/mcp-full-surface.md
// B3 "Rounds", B6 seven-type table), group `rounds`, profile `lean`.
//
// No tool branches on the tournament type: each one builds exactly one REST
// call and the route decides what the type allows. A tool used on the wrong
// type (enter_results on a team tournament, swap_colors on KNOCKOUT, …) gets
// the route's 400/404 passed through unchanged — never remapped to another
// tool. Only `get_round`'s trimming looks at the response shape (team rounds
// carry `teamPairings`).
//
// The four PATCH R tools share one route (`PATCH …/rounds/{roundNumber}`),
// which multiplexes on the body: `{results}` (individual types),
// `{boardResults}` / `{boardPlayerUpdates}` (team types), `{action:"reopen"}`.

import { z } from "zod";
import { startingPositionOverrideSchema } from "@/lib/validations/chess960";
import {
  batchPairingMutationSchema,
  exclusionPutSchema,
  regenerateRoundSchema,
  resolveTiedMatchSchema,
  swapColorsSchema,
} from "@/lib/validations/pairing";
import {
  updateBoardPlayersSchema,
  updateResultsSchema,
  updateTeamResultsSchema,
} from "@/lib/validations/round";
import { standingsQuerySchema } from "@/lib/validations/standings-query";
import { fillRandomSchema } from "@/lib/validations/fill-random";
import { fill, qs } from "../http";
import { apiResult } from "../result";
import { trimRound, trimStandings } from "../trim";
import { defineTool, type ToolDefinition } from "../types";

const T = "/api/tournaments/{id}";
const ROUNDS = `${T}/rounds`;
const R = `${T}/rounds/{roundNumber}`;

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, openWorldHint: false } as const;
const IDEMPOTENT_WRITE = { ...WRITE, idempotentHint: true } as const;

const tournamentId = z.string().trim().min(1).describe("Tournament id");
const roundNumber = z.number().int().min(1).describe("Round number (1-based)");
const verbose = z.boolean().optional().describe("Return the raw REST body instead of the compact form");
const breakGlass = z
  .boolean()
  .optional()
  .describe(
    "FIDE mode only: irreversibly revoke FIDE mode to allow this pairing override (otherwise 409 FIDE_MODE_LOCKED)",
  );

/** `{ id, roundNumber }` for `fill` from a tool's args. */
const rp = (a: { tournamentId: string; roundNumber: number }) => ({ id: a.tournamentId, roundNumber: a.roundNumber });

const generateShape = {
  tournamentId,
  force: z
    .boolean()
    .optional()
    .describe(
      "Proceed despite the pre-round-1 'participants not sorted' check (409 PARTICIPANTS_NOT_SORTED, payload names the criterion = tournament sortingDisplay and fideRelevant). The override is recorded in the audit log; for SWISS/SWISS_TEAM under active FIDE mode an unsorted start is refused (409 FIDE_MODE_LOCKED) — sort first (resort_players / sort_teams).",
    ),
  manual: z
    .boolean()
    .optional()
    .describe("SWISS only: create an empty round to pair by hand with edit_pairings (no pairing engine)"),
  acknowledge: z
    .array(z.string())
    .optional()
    .describe(
      "Block codes to accept (a refusal answers 409 with block.overridable and block.ack): e.g. TOURNAMENT_COMPLETED reopens the tournament, ROUNDS_LIMIT_REACHED adds one planned round. Each accepted block is backed up and audited.",
    ),
  unratedLottery: z
    .boolean()
    .optional()
    .describe(
      "SWISS/SWISS_TEAM round 1 with unratedHandling ESTIMATE_REQUIRED only (else 409 UNRATED_LOTTERY_NOT_APPLICABLE; under FIDE mode 409 FIDE_MODE_LOCKED): shuffle the start list, sort unrated players last, then pair (implies force)",
    ),
  previewHash: z
    .string()
    .optional()
    .describe(
      "Commit a preview_round result: its previewHash (with previewToken and the same manual / acknowledge). Creates exactly the previewed round, or answers 409 PREVIEW_STALE (nothing written) when anything changed — preview again.",
    ),
  previewToken: z.string().optional().describe("The previewToken of the same preview_round result."),
};
const previewShape = {
  tournamentId,
  manual: generateShape.manual,
  acknowledge: z
    .array(z.string())
    .optional()
    .describe(
      "Block codes to accept: the preview then shows the round as it would be after accepting (still nothing written); commit with the same list.",
    ),
};
const roundShape = { tournamentId, roundNumber };
const getRoundShape = { tournamentId, roundNumber, verbose };
const deleteRoundShape = { tournamentId, roundNumber, breakGlass };

const enterResultsInput = z.object({ tournamentId, roundNumber, ...updateResultsSchema.shape });
const enterBoardResultsInput = z.object({ tournamentId, roundNumber, ...updateTeamResultsSchema.shape });
const boardLineupInput = z.object({ tournamentId, roundNumber, ...updateBoardPlayersSchema.shape });
const editPairingsInput = z.object({
  tournamentId,
  roundNumber,
  ...batchPairingMutationSchema.shape,
  breakGlass,
  acknowledge: z
    .array(z.string())
    .optional()
    .describe(
      "Codes of accepted explained blocks, e.g. PLAYER_WITHDRAWN (reinstates the player), PLAYER_ACTIVE_ELSEWHERE (also when a move made them active in another tournament of the event), WAM_CROSS_GROUP_GAME",
    ),
});
const swapColorsInput = z.object({ tournamentId, roundNumber, ...swapColorsSchema.shape });
const exclusionsInput = z.object({ tournamentId, roundNumber, ...exclusionPutSchema.shape });
const regenerateInput = z.object({
  tournamentId,
  roundNumber,
  keepPaired: regenerateRoundSchema.shape.keepPaired.describe(
    "SWISS only: keep the boards already paired by hand (and requested byes), let the engine pair everyone else",
  ),
});
const resolveTiedInput = z.object({ tournamentId, roundNumber, ...resolveTiedMatchSchema.shape });
const fillRandomInput = z.object({ tournamentId, roundNumber, ...fillRandomSchema.shape });
// `.extend` keeps the "exactly one of sp / fen / redraw" refinement.
const startingPositionInput = startingPositionOverrideSchema.extend({ tournamentId, roundNumber });

// standingsQuerySchema parses raw query strings (`round` is a digit string);
// MCP callers pass a number, the other two fields are reused as-is.
const standingsShape = {
  tournamentId,
  round: z.number().int().min(1).optional().describe("Standings after this round (default: latest)"),
  stageId: standingsQuerySchema.shape.stageId.describe("Multi-stage pipelines: standings of this stage"),
  view: standingsQuerySchema.shape.view.describe('"final" = combined final ranking across all stages'),
  verbose,
};

export const tools: ToolDefinition[] = [
  defineTool({
    name: "generate_round",
    title: "Generate round",
    description:
      "Pair the next round. SWISS, SWISS_TEAM: next round. KNOCKOUT, KNOCKOUT_TEAM: next bracket round incl. tiebreak rounds. ROUND_ROBIN, RR_TEAM, WAM: the WHOLE schedule in one call (WAM needs create_wam_groups first). Previous rounds must be complete. Auto-backup first. With previewHash + previewToken (preview_round): exactly the previewed round. A parallel second call: 409 ROUND_ALREADY_CREATED.",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: generateShape,
    rest: [{ method: "POST", path: ROUNDS }],
    annotations: WRITE,
    handler: async (args: z.infer<z.ZodObject<typeof generateShape>>, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "POST",
          path: fill(ROUNDS, { id: args.tournamentId }),
          query: qs({
            force: args.force ? "1" : undefined,
            manual: args.manual ? "1" : undefined,
            unratedLottery: args.unratedLottery ? "1" : undefined,
            ack: args.acknowledge?.length ? args.acknowledge.join(",") : undefined,
          }),
          ...(args.previewHash
            ? { body: { previewHash: args.previewHash, previewToken: args.previewToken ?? "" } }
            : {}),
        }),
      ),
  }),
  defineTool({
    name: "preview_round",
    title: "Preview round",
    description:
      "Dry run of generate_round for all seven types: the round(s) that would be created (boards, colours, byes, team matches, bracket slots; a ROUND_ROBIN / RR_TEAM / WAM schedule in full), points before the round, every block with its ways out; writes nothing. Commit with generate_round + previewHash + previewToken (+ same manual / acknowledge).",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: previewShape,
    rest: [{ method: "POST", path: ROUNDS }],
    annotations: WRITE,
    handler: async (args: z.infer<z.ZodObject<typeof previewShape>>, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "POST",
          path: fill(ROUNDS, { id: args.tournamentId }),
          query: qs({
            preview: "1",
            manual: args.manual ? "1" : undefined,
            ack: args.acknowledge?.length ? args.acknowledge.join(",") : undefined,
          }),
        }),
      ),
  }),
  defineTool({
    name: "get_round",
    title: "Get round",
    description:
      "One round with its pairings. Individual types (SWISS, ROUND_ROBIN, WAM, KNOCKOUT) → { kind: individual, pairings[] } with pairing ids for enter_results; team types (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM) → { kind: team, matches[].boards[] } with board ids for enter_board_results; matches[].id = team match id, with its own scheduledAt / postponedFrom when set.",
    group: "rounds",
    profile: "lean",
    tier: "read",
    inputSchema: getRoundShape,
    rest: [{ method: "GET", path: R }],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof getRoundShape>>, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: fill(R, rp(args)) }), {
        trim: args.verbose ? undefined : trimRound,
      }),
  }),
  defineTool({
    name: "enter_results",
    title: "Enter results",
    description:
      "Individual types (SWISS, ROUND_ROBIN, WAM, KNOCKOUT): set game results by pairingId (KNOCKOUT multi-game matches have several pairings per slot). The round completes when all results are in. Team types: use enter_board_results (REST 400 otherwise). Not on COMPLETED rounds (reopen_round first).",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: enterResultsInput,
    rest: [{ method: "PATCH", path: R }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, roundNumber: n, ...body }: z.infer<typeof enterResultsInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "PATCH", path: fill(R, { id, roundNumber: n }), body })),
  }),
  defineTool({
    name: "enter_board_results",
    title: "Enter board results",
    description:
      "Team types only (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM): set board results by boardPairingId (from get_round matches[].boards[]); match scores are recomputed. Individual types: use enter_results. Not on COMPLETED rounds (reopen_round first).",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: enterBoardResultsInput,
    rest: [{ method: "PATCH", path: R }],
    annotations: IDEMPOTENT_WRITE,
    handler: async (
      { tournamentId: id, roundNumber: n, ...body }: z.infer<typeof enterBoardResultsInput>,
      ctx,
    ) => apiResult(await ctx.callApi({ method: "PATCH", path: fill(R, { id, roundNumber: n }), body })),
  }),
  defineTool({
    name: "set_board_lineup",
    title: "Set board line-up",
    description:
      "Team types only (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM): change which team members play on which board of a match (white/black player per boardPairingId). Player ids from list_teams / get_round team members; they must belong to the playing teams. Not on COMPLETED rounds.",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: boardLineupInput,
    rest: [{ method: "PATCH", path: R }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, roundNumber: n, ...body }: z.infer<typeof boardLineupInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "PATCH", path: fill(R, { id, roundNumber: n }), body })),
  }),
  defineTool({
    name: "fill_round_random",
    title: "Fill round with random results",
    description:
      "TEST COPIES ONLY (copy_tournament test=true): fill the round's open games with seeded random results through normal result entry. All seven types: team types fill every board; KNOCKOUT / KNOCKOUT_TEAM matches never end level unless avoidTies=false. Byes untouched. Returns the seed. A real tournament: 409 FILL_RANDOM_NOT_TEST_COPY, never overridable.",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: fillRandomInput,
    rest: [{ method: "POST", path: `${R}/fill-random` }],
    annotations: WRITE,
    handler: async (args: z.infer<typeof fillRandomInput>, ctx) => {
      const { tournamentId: _t, roundNumber: _r, ...body } = args;
      return apiResult(
        await ctx.callApi({ method: "POST", path: fill(`${R}/fill-random`, rp(args)), body }),
      );
    },
  }),
  defineTool({
    name: "reopen_round",
    title: "Reopen round",
    description:
      "Reopen a COMPLETED round (status → IN_PROGRESS) to correct a result; later rounds are untouched and the round re-locks once all results are in. A finished tournament goes back to IN_PROGRESS (a knockout's decided bracket too). All 7 types. Needs full (not operations-only) access.",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: roundShape,
    rest: [{ method: "PATCH", path: R }],
    annotations: IDEMPOTENT_WRITE,
    handler: async (args: { tournamentId: string; roundNumber: number }, ctx) =>
      apiResult(
        await ctx.callApi({ method: "PATCH", path: fill(R, rp(args)), body: { action: "reopen" } }),
      ),
  }),
  defineTool({
    name: "delete_round",
    title: "Delete round",
    description:
      "Delete a round (auto-backup first). SWISS, KNOCKOUT, KNOCKOUT_TEAM, SWISS_TEAM: latest round only, not COMPLETED. ROUND_ROBIN, RR_TEAM, WAM: deletes ALL rounds (whole schedule) unless rrMode manual. FIDE mode with results needs breakGlass. Destructive.",
    group: "rounds",
    profile: "lean",
    tier: "destructive",
    inputSchema: deleteRoundShape,
    rest: [{ method: "DELETE", path: R }],
    annotations: { ...WRITE, destructiveHint: true },
    handler: async (args: z.infer<z.ZodObject<typeof deleteRoundShape>>, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "DELETE",
          path: fill(R, rp(args)),
          ...(args.breakGlass ? { body: { breakGlass: true } } : {}),
        }),
      ),
  }),
  defineTool({
    name: "edit_pairings",
    title: "Edit pairings",
    description:
      "Manually update, delete and add pairings of a PAIRED or IN_PROGRESS round in one batch (blackPlayerId null = bye); a game with a result stays as it is (409 PAIRING_HAS_RESULT); any other status: 409 ROUND_NOT_PAIRED. Individual types only (team: 400), mainly SWISS. FIDE mode needs breakGlass. A withdrawn player answers 409 PLAYER_WITHDRAWN: resend with acknowledge to reinstate.",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: editPairingsInput,
    rest: [{ method: "PATCH", path: `${R}/pairings` }],
    annotations: WRITE,
    handler: async (
      { tournamentId: id, roundNumber: n, breakGlass: glass, ...body }: z.infer<typeof editPairingsInput>,
      ctx,
    ) =>
      apiResult(
        await ctx.callApi({
          method: "PATCH",
          path: fill(`${R}/pairings`, { id, roundNumber: n }),
          body: { ...body, ...(glass ? { breakGlass: true } : {}) },
        }),
      ),
  }),
  defineTool({
    name: "swap_colors",
    title: "Swap colors",
    description:
      "Swap white/black of one or more games of a PAIRED or IN_PROGRESS round. SWISS, ROUND_ROBIN, WAM only (400 for KNOCKOUT and team types). FIDE mode needs breakGlass.",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: swapColorsInput,
    rest: [{ method: "POST", path: `${R}/pairings/swap-colors` }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, roundNumber: n, ...body }: z.infer<typeof swapColorsInput>, ctx) =>
      apiResult(
        await ctx.callApi({ method: "POST", path: fill(`${R}/pairings/swap-colors`, { id, roundNumber: n }), body }),
      ),
  }),
  defineTool({
    name: "regenerate_round",
    title: "Regenerate round",
    description:
      "Re-pair a PAIRED round that has no results yet with the Swiss engine (e.g. after changing exclusions or withdrawals). Intended for SWISS. keepPaired=true (SWISS only): keep hand-paired boards and pair only the remaining players (e.g. after edit_pairings on a manual round). Auto-backup first; no results are lost. Players subscribed to pairing notifications are told their new pairings.",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: regenerateInput,
    rest: [{ method: "POST", path: `${R}/regenerate` }],
    annotations: WRITE,
    handler: async ({ keepPaired, ...args }: z.infer<typeof regenerateInput>, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "POST",
          path: fill(`${R}/regenerate`, rp(args)),
          ...(keepPaired ? { body: { keepPaired: true } } : {}),
        }),
      ),
  }),
  defineTool({
    name: "get_round_exclusions",
    title: "Get round exclusions",
    description:
      "Player ids excluded from pairing in a round (approved bye requests / arbiter exclusions: playerIds) and players' bye requests still awaiting the arbiter (pendingPlayerIds). Mainly SWISS; read-only.",
    group: "rounds",
    profile: "lean",
    tier: "read",
    inputSchema: roundShape,
    rest: [{ method: "GET", path: `${R}/exclusions` }],
    annotations: READ_ONLY,
    handler: async (args: { tournamentId: string; roundNumber: number }, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: fill(`${R}/exclusions`, rp(args)) })),
  }),
  defineTool({
    name: "set_round_exclusions",
    title: "Set round exclusions",
    description:
      "Replace the arbiter's list of players excluded from pairing in a round (empty list clears). Players' own bye requests are kept: listed = approved, approved but left out = rejected, pending stays pending. SWISS (and a round robin in manual mode) only: elsewhere, or once the round has results, 409 explains why it would have no effect. Follow with regenerate_round if the round is already paired.",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: exclusionsInput,
    rest: [{ method: "PUT", path: `${R}/exclusions` }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, roundNumber: n, ...body }: z.infer<typeof exclusionsInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "PUT", path: fill(`${R}/exclusions`, { id, roundNumber: n }), body })),
  }),
  defineTool({
    name: "resolve_tied_match",
    title: "Resolve tied knockout match",
    description:
      "KNOCKOUT and KNOCKOUT_TEAM only: declare the winner of a tied match slot (slotNumber = koBracketSlot from get_round) so the bracket can advance. winnerId is a player id (KNOCKOUT) or team id (KNOCKOUT_TEAM). 404 for other types.",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: resolveTiedInput,
    rest: [{ method: "POST", path: `${R}/resolve-tied-match` }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, roundNumber: n, ...body }: z.infer<typeof resolveTiedInput>, ctx) =>
      apiResult(
        await ctx.callApi({ method: "POST", path: fill(`${R}/resolve-tied-match`, { id, roundNumber: n }), body }),
      ),
  }),
  defineTool({
    name: "set_starting_position",
    title: "Set Chess960 starting position",
    description:
      "Chess960 tournaments (any type): override the starting position of a round, or of one game (pairingId / boardPairingId), with exactly one of sp (0-959), fen or redraw. Not on COMPLETED rounds.",
    group: "rounds",
    profile: "lean",
    tier: "write",
    inputSchema: startingPositionInput,
    rest: [{ method: "PUT", path: `${R}/starting-position` }],
    annotations: WRITE,
    handler: async (
      { tournamentId: id, roundNumber: n, ...body }: z.infer<typeof startingPositionInput>,
      ctx,
    ) =>
      apiResult(
        await ctx.callApi({ method: "PUT", path: fill(`${R}/starting-position`, { id, roundNumber: n }), body }),
      ),
  }),
  defineTool({
    name: "get_standings",
    title: "Get standings",
    description:
      "Standings of any of the 7 types (individual rows, team match/game points, WAM groups, grouped round-robin stages one table per group, KNOCKOUT entries), optionally after a round, for one stage, or view final. Tiebreaks folded into tb: {abbreviation: value}; verbose returns the raw body.",
    group: "rounds",
    profile: "lean",
    tier: "read",
    inputSchema: standingsShape,
    rest: [{ method: "GET", path: `${T}/standings` }],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof standingsShape>>, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "GET",
          path: fill(`${T}/standings`, { id: args.tournamentId }),
          query: qs({
            round: args.round !== undefined ? String(args.round) : undefined,
            stageId: args.stageId,
            view: args.view,
          }),
        }),
        { trim: args.verbose ? undefined : trimStandings },
      ),
  }),
];
