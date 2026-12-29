// MCP prompts (docs/plans/mcp-full-surface.md B7): canned workflows that tell
// the client which tools to call, in which order. They only produce text; the
// tools they name enforce their own tiers. Prompt arguments are strings by
// MCP spec, so every schema here is z.string().

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { GetPromptResult } from "@modelcontextprotocol/sdk/types.js";

export interface PromptDefinition {
  name: string;
  title: string;
  description: string;
  argsSchema: z.ZodRawShape;
  build: (args: Record<string, string | undefined>) => string;
}

const tournamentId = z.string().trim().min(1).describe("Tournament id (from list_tournaments)");

export const PROMPTS: readonly PromptDefinition[] = [
  {
    name: "run_next_round",
    title: "Run the next round",
    description: "Check a tournament is ready, generate the next round and report the pairings.",
    argsSchema: { tournamentId },
    build: ({ tournamentId: id }) =>
      [
        `Run the next round of tournament ${id}. Work step by step and stop to ask me before anything irreversible.`,
        `1. Call get_tournament (id "${id}") to learn its type, status, rounds played and total rounds.`,
        "2. Call get_tournament_checklist and report any blocking items.",
        "3. If a round exists, call get_round for the latest round and confirm every result is entered. If results are missing, list the open boards and stop.",
        "4. For SWISS/SWISS_TEAM, call list_check_ins and mark_absent_players only if I confirm; for WAM make sure groups exist (create_wam_groups).",
        "5. Call generate_round. ROUND_ROBIN, RR_TEAM and WAM generate the whole schedule at once; SWISS, SWISS_TEAM and knockout types generate one round.",
        "6. Call get_round for the new round and present the pairings as a compact table (board, white, black / home, away).",
        "If any call returns an error, quote it verbatim and suggest the fix instead of retrying blindly.",
      ].join("\n"),
  },
  {
    name: "enter_results_from_sheet",
    title: "Enter results from a sheet",
    description: "Parse a pasted result sheet and enter it for one round after confirmation.",
    argsSchema: {
      tournamentId,
      round: z.string().trim().regex(/^\d+$/).describe("Round number"),
      sheet: z.string().min(1).describe("Pasted result sheet (any readable format)"),
    },
    build: ({ tournamentId: id, round, sheet }) =>
      [
        `Enter the results of round ${round} of tournament ${id} from the sheet below.`,
        `1. Call get_round (tournament "${id}", round ${round}) to get the pairing ids and board order.`,
        "2. Match every sheet line to a pairing by board number and player names. Results use 1-0, 0-1, ½-½ (or 0.5-0.5), +/- (forfeit), -/- (double forfeit) and ½K-½K (forfeit draw / kampfloses Remis → DRAW_FORFEIT) notation.",
        "3. Show me the matched list and any line you could not match; wait for my confirmation.",
        "4. For individual types call enter_results; for team types (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM) call enter_board_results.",
        "5. Call get_round again to verify, then get_standings and show the top 10.",
        "",
        "Sheet:",
        sheet ?? "",
      ].join("\n"),
  },
  {
    name: "tournament_health_check",
    title: "Tournament health check",
    description: "Audit a tournament for missing results, open disputes, pending submissions and setup problems.",
    argsSchema: { tournamentId },
    build: ({ tournamentId: id }) =>
      [
        `Run a health check on tournament ${id} and report findings by severity. Do not change anything.`,
        `1. get_tournament (id "${id}"): type, status, rounds.`,
        "2. get_tournament_checklist: list every open item.",
        "3. get_round for the latest round: missing results.",
        "4. list_disputes and list_result_submissions: anything pending.",
        "5. list_registrations (if registration is open): pending approvals.",
        "6. get_standings: sanity-check (duplicate ranks, withdrawn players still paired).",
        "Finish with a short prioritized to-do list naming the tool that fixes each item.",
      ].join("\n"),
  },
  {
    name: "setup_tournament_from_brief",
    title: "Set up a tournament from a brief",
    description: "Create and configure a tournament from a free-text brief (type, rounds, time control, players).",
    argsSchema: {
      brief: z.string().min(1).describe("Free-text description: name, type, dates, rounds, time control, tiebreaks, players"),
    },
    build: ({ brief }) =>
      [
        "Set up a new tournament from the brief below. Confirm the plan with me before creating anything.",
        "1. Extract: name, type (SWISS, ROUND_ROBIN, WAM, KNOCKOUT, SWISS_TEAM, RR_TEAM or KNOCKOUT_TEAM), dates, location, rounds, time control, tiebreaks, player list.",
        "2. Show the extracted settings and ask for missing essentials (at least name and type).",
        "3. create_tournament with the confirmed settings.",
        "4. set_tournament_settings for tiebreaks and the round schedule if given.",
        "5. Players: add_players_bulk (individual types) or create_team + set_team_members (team types). Use search_players to fill ratings/FIDE ids when only names are given.",
        "6. get_tournament_checklist and report what is still open.",
        "",
        "Brief:",
        brief ?? "",
      ].join("\n"),
  },
  {
    name: "close_stage_and_advance",
    title: "Close a stage and advance",
    description: "Preview qualifiers of a multi-stage tournament's active stage, close it and start the next stage.",
    argsSchema: {
      tournamentId,
      stageId: z.string().trim().min(1).optional().describe("Stage id; defaults to the active stage"),
    },
    build: ({ tournamentId: id, stageId }) =>
      [
        `Close ${stageId ? `stage ${stageId}` : "the active stage"} of tournament ${id} and advance the qualifiers.`,
        `1. list_stages (tournament "${id}") and identify the stage and the next one.`,
        "2. Confirm all rounds of the stage are complete (get_round for its last round).",
        "3. preview_stage_qualifiers and show me who advances, including any cut ties.",
        "4. After my confirmation call close_stage with the previewHash from step 3 (a changed preview means results moved; re-run the preview).",
        "5. generate_round to start the next stage, then get_round and show its pairings.",
      ].join("\n"),
  },
];

export function buildPromptResult(def: PromptDefinition, args: Record<string, string | undefined>): GetPromptResult {
  return {
    description: def.description,
    messages: [{ role: "user", content: { type: "text", text: def.build(args) } }],
  };
}

export function registerPrompts(server: McpServer): void {
  for (const def of PROMPTS) {
    server.registerPrompt(
      def.name,
      { title: def.title, description: def.description, argsSchema: def.argsSchema },
      (args) => buildPromptResult(def, args as Record<string, string | undefined>),
    );
  }
}
