// REST route catalogue for the MCP escape hatch (docs/plans/mcp-full-surface.md B4/B5).
//
// Hand-maintained, test-enforced: `__tests__/api-catalog-completeness.test.ts`
// walks every `src/app/api/**/route.ts` and fails when an exported method is
// neither catalogued here nor listed in EXCLUDED_ROUTES. Adding a route
// therefore forces a decision about its MCP fate.
//
// - `path` is a template derived from the App Router directory names:
//   `[id]` → `{id}`, `[slugOrId]` → `{slugOrId}`, `[...rest]` → `{...rest}`.
// - `tier` mirrors the route's own guard (requireAuth + canManageTournaments →
//   read/write, requireAdmin → admin, requireSuperAdmin → super_admin,
//   requireAuth only → player, anonymous → public). A scoped grant guard that
//   no global role satisfies on its own — the team official / club official
//   guards, or "the division's director OR a club admin of the team's club"
//   (team leagues, Phase 5) — is also `player`: any
//   account can hold the grant; the description names who the route's guard admits (review m27).
//   It is only an early, clearer refusal; the REST layer stays the single
//   enforcement point.
// - `destructive` is DERIVED from `isDestructiveApiRoute()` (scope.ts), never
//   hand-set, so REST enforcement, tool tiers and UI copy cannot drift.
// - `body` is the Zod schema the route itself parses (imported, never copied).
//   Hand-validated routes carry a `bodyHint` instead.
// - `curated` names the B3 tools that wrap the route; `[]`/absent means the
//   route is reachable only through `call_api`.

import { swissGroupsSchema } from "@/lib/validations/swiss-groups";
import { z } from "zod";
import { isDestructiveApiRoute, normalizeApiPath } from "@/lib/api-token/scope";
import type { ApiTier, HttpMethod, ToolGroup } from "./types";

import { adminUserCreateSchema, adminUserPatchSchema } from "@/lib/validations/admin-user";
import { accessSlipIssueSchema, accessSlipRevokeSchema } from "@/lib/validations/access-slips";
import { fideSyncJobSchema, percentileBackfillSchema } from "@/lib/validations/admin-jobs";
import { backupSchema } from "@/lib/validations/backup";
import {
  broadcastManualMatchSchema,
  broadcastSourceSchema,
  broadcastSourceUpdateSchema,
  broadcastTestConnectionSchema,
} from "@/lib/validations/broadcast";
import { categoryConfigPutSchema } from "@/lib/validations/category";
import { checkInScanSchema, manualCheckInSchema } from "@/lib/validations/check-in";
import { startingPositionOverrideSchema } from "@/lib/validations/chess960";
import { addCollaboratorSchema, updateCollaboratorSchema } from "@/lib/validations/collaborator";
import { disputeResolutionSchema } from "@/lib/validations/dispute";
import { eventFormSchema } from "@/lib/validations/event";
import {
  clubVenueSchema,
  leagueClubSchema,
  leagueRegulationSchema,
  teamPenaltySchema,
  seasonRolloverSchema,
  teamClubSchema,
  teamMoveSchema,
} from "@/lib/validations/league";
import { followUpCreateSchema, followUpRulesSchema, followUpTransferSchema } from "@/lib/validations/follow-up";
import { forbiddenPairsPutSchema } from "@/lib/validations/forbidden-pair";
import { importUrlSchema } from "@/lib/validations/import-url";
import { appSettingPutSchema } from "@/lib/validations/app-settings";
import { ingestFeedCreateSchema, ingestFeedUpdateSchema } from "@/lib/validations/ingest-feed";
import {
  batchPairingMutationSchema,
  teamPairingMutationSchema,
  exclusionPutSchema,
  regenerateRoundSchema,
  resolveTiedMatchSchema,
  moveBoardSchema,
  swapColorsSchema,
} from "@/lib/validations/pairing";
import {
  bulkActiveSchema,
  bulkPlayersSchema,
  movePlayersSchema,
  playerCreateSchema,
  playerFormSchema,
  playerPatchSchema,
  resortBodySchema,
  seedingSchema,
} from "@/lib/validations/player";
import { prizeConfigListSchema } from "@/lib/validations/prize";
import { aliasClaimSchema, profileUpdateSchema } from "@/lib/validations/profile";
import { fideImportSchema, updateRatingsSchema } from "@/lib/validations/rating-list";
import {
  bulkRegistrationActionSchema,
  playerRegistrationApprovalSchema,
  teamRegistrationApprovalSchema,
} from "@/lib/validations/registration";
import { createReportLayoutSchema, updateReportLayoutSchema } from "@/lib/validations/report-layout";
import { resultSubmissionApprovalSchema } from "@/lib/validations/result-submission";
import {
  forceCompleteRoundSchema,
  updateBoardPlayersSchema,
  updateResultsSchema,
  updateTeamResultsSchema,
} from "@/lib/validations/round";
import { schedulePutSchema } from "@/lib/validations/schedule";
import { tournamentCopySchema } from "@/lib/validations/tournament-copy";
import { fillRandomSchema } from "@/lib/validations/fill-random";
import {
  fromPresetSchema,
  stageCloseSchema,
  stageCreateSchema,
  stageReorderSchema,
  stageUpdateSchema,
} from "@/lib/validations/stage";
import { subgroupMembersSchema, subgroupNameSchema } from "@/lib/validations/subgroup";
import { memberAssignmentSchema, teamCreateSchema, teamPatchSchema, teamSortSchema } from "@/lib/validations/team";
import { paymentSchema } from "@/lib/fees/payment";
import { nearestSchema } from "@/lib/geo/nearby";
import { clockActionSchema } from "@/lib/hall/clock";
import { surveySchema } from "@/lib/survey/questions";
import { hallLayoutSchema, hallTemplateSchema } from "@/lib/hall/plan";
import { reportDecisionSchema } from "@/lib/player-reports/rules";
import { waitlistActionSchema } from "@/lib/registration/waitlist";
import { missedRoundsBodySchema } from "@/lib/late-entry/missed-rounds";
import { tiebreakConfigPutSchema } from "@/lib/validations/tiebreak";
import { imagePatchSchema } from "@/lib/validations/tournament-image";
import { tournamentFormSchema } from "@/lib/validations/tournament";
import {
  drawNumbersPutSchema,
  matchDayPutSchema,
  matchFactsPatchSchema,
  postponementActionSchema,
  postponementRequestSchema,
  seasonCalendarPutSchema,
} from "@/lib/validations/match-facts";
import {
  lineupSubmitSchema,
  participationSchema,
  squadEntryCreateSchema,
  squadEntryPatchSchema,
  squadOrderSchema,
  squadSettingsSchema,
} from "@/lib/validations/lineup";
import { arbiterControlSchema, onlineChatSchema, onlineStartSchema } from "@/lib/validations/online";
import { captainReportSchema, directorReportSchema } from "@/lib/validations/match-report";
import { clubOfficialInviteSchema, teamOfficialInviteSchema } from "@/lib/validations/league-officials";
import {
  clubEventSchema,
  clubGameDecisionSchema,
  clubGameEditSchema,
  clubGameSchema,
  clubJoinDecisionSchema,
  clubJoinRequestSchema,
  clubMemberSchema,
  clubRatingSettingsSchema,
  clubTournamentPlayerSchema,
  clubTournamentSchema,
  clubTournamentUpdateSchema,
} from "@/lib/validations/club-rating";
import { wamGroupsCreateSchema } from "@/lib/validations/wam";

// ─── Types ───────────────────────────────────────────────────────────────

export type ApiResponseKind = "json" | "text" | "binary" | "empty";

export interface ApiRouteSpec {
  method: HttpMethod;
  /** Template, e.g. "/api/tournaments/{id}/rounds/{roundNumber}". */
  path: string;
  tier: ApiTier;
  description: string;
  /** Zod schema the route parses, "multipart" for form uploads, "none" when the route reads no body. */
  body?: z.ZodType | "multipart" | "none";
  /** Hand-written body description for routes without a (complete) Zod schema. */
  bodyHint?: string;
  /** Query-string parameter names the route reads. */
  query?: string[];
  response: ApiResponseKind;
  /** B3 tool names that wrap this route; empty → reachable only through `call_api`. */
  curated?: string[];
  group: ToolGroup;
}

export interface ApiRouteEntry extends ApiRouteSpec {
  /** Derived via isDestructiveApiRoute() on a sample concrete path; never hand-set. */
  readonly destructive: boolean;
}

export const EXCLUSION_REASONS = [
  "auth-bootstrap",
  "impersonation",
  "internal",
  "self",
  "ingest-token",
  "browser-asset",
  "sse",
  "portal-cookie",
  "push-device",
  "duplicate",
  "offline-page",
  "offline-sync",
  "offline-stats",
] as const;

export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

export const EXCLUSION_REASON_TEXT: Record<ExclusionReason, string> = {
  "auth-bootstrap":
    "credential / session bootstrap; a token holder is already authenticated and a token must never mint credentials",
  impersonation: "impersonation is a browser-session feature and never available to API tokens",
  internal: "server-to-server endpoint",
  self: "the MCP endpoint itself / health probe (use the get_health tool)",
  "ingest-token": "authenticated by the broadcast source's own ingest token",
  "browser-asset": "browser asset or redirect with no value for an MCP client",
  sse: "server-sent event stream (use get_job for a job's output tail, the online overview GET for online games)",
  "portal-cookie":
    "player self-service authenticated by the portal cookie / e-mail token; cannot be driven with a Bearer token",
  "push-device":
    "anonymous browser push follows, keyed by the device's own push subscription; an MCP client has no push subscription",
  duplicate: "duplicated by run_admin_job (non-blocking job routes)",
  "offline-page":
    "a page action of the offline binary only (404 outside the offline profile); not offered to MCP clients",
  "offline-sync":
    "the offline app's sync with this server (whole-tournament payloads, a checkout lock held by one laptop; 404 unless offline.syncEnabled); driven by the binary's sync client, not by MCP clients",
  "offline-stats":
    "the offline app's statistics (docs/plans/offline-single-binary.md, Phase 3c): the binary's public daily hello and the admin CSV of the counts; not a tool for MCP clients",
};

export interface ExcludedRoute {
  /** Absent → every exported method of the route file. */
  method?: HttpMethod;
  path: string;
  reason: ExclusionReason;
}

// ─── Template helpers ────────────────────────────────────────────────────

const PARAM_RE = /^\{([A-Za-z][A-Za-z0-9_]*)\}$/;
const CATCH_ALL_RE = /^\{\.\.\.([A-Za-z][A-Za-z0-9_]*)\}$/;
const LITERAL_RE = /^[A-Za-z0-9._-]+$/;

type TemplateSegment =
  | { kind: "literal"; value: string }
  | { kind: "param"; name: string }
  | { kind: "catchAll"; name: string };

/** Parse a template into segments; null when malformed. */
export function parseTemplate(template: string): TemplateSegment[] | null {
  if (!template.startsWith("/api/") || template.endsWith("/")) return null;
  const raw = template.split("/").slice(1);
  const out: TemplateSegment[] = [];
  for (let i = 0; i < raw.length; i++) {
    const seg = raw[i];
    const param = PARAM_RE.exec(seg);
    const catchAll = CATCH_ALL_RE.exec(seg);
    if (param) out.push({ kind: "param", name: param[1] });
    else if (catchAll) {
      if (i !== raw.length - 1) return null;
      out.push({ kind: "catchAll", name: catchAll[1] });
    } else if (LITERAL_RE.test(seg)) out.push({ kind: "literal", value: seg });
    else return null;
  }
  return out;
}

export function isWellFormedTemplate(template: string): boolean {
  return parseTemplate(template) !== null;
}

/** A concrete path for a template: every `{param}` becomes `sample-<param>`. */
export function samplePathFor(template: string): string {
  return template.replace(/\{(?:\.\.\.)?([A-Za-z][A-Za-z0-9_]*)\}/g, (_m, name: string) => `sample-${name}`);
}

/**
 * Split a concrete request path into decoded segments the way the App Router
 * sees them: query/hash dropped, empty segments (`//`, trailing `/`) ignored,
 * each segment percent-decoded on its own. Null when a decoded segment would
 * smuggle a separator.
 */
function concreteSegments(path: string): string[] | null {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  const segs: string[] = [];
  for (const raw of pathname.split("/")) {
    if (raw.length === 0) continue;
    let seg = raw;
    try {
      seg = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (seg.includes("/") || seg.includes("\\")) return null;
    segs.push(seg);
  }
  return segs;
}

/** Specificity rank per segment (literal 2 > param 1 > catch-all 0); null when no match. */
function matchRank(template: TemplateSegment[], segs: string[]): number[] | null {
  const rank: number[] = [];
  for (let i = 0; i < template.length; i++) {
    const t = template[i];
    if (t.kind === "catchAll") {
      if (segs.length <= i) return null;
      rank.push(0);
      return rank;
    }
    const s = segs[i];
    if (s === undefined) return null;
    if (t.kind === "literal") {
      if (t.value !== s) return null;
      rank.push(2);
    } else {
      if (s.length === 0) return null;
      rank.push(1);
    }
  }
  return template.length === segs.length ? rank : null;
}

function compareRank(a: number[], b: number[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

// ─── Catalogue ───────────────────────────────────────────────────────────

const T = "/api/tournaments/{id}";
const R = `${T}/rounds/{roundNumber}`;
const P = "/api/public/tournaments/{slugOrId}";
const PL = "/api/public/players";

const roundPatchBody = z.union([
  updateResultsSchema,
  updateTeamResultsSchema,
  updateBoardPlayersSchema,
  z.object({ action: z.literal("reopen") }),
  forceCompleteRoundSchema,
]);

const IMPORT_FORM_HINT =
  'multipart/form-data: file (required), ratedFide ("true"|"false"), ratedNational ("true"|"false"), fallbackName?, typeOverride?';

const SPECS: ApiRouteSpec[] = [
  // ── Tournaments ──────────────────────────────────────────────────────
  { method: "GET", path: "/api/tournaments", tier: "read", group: "tournaments", response: "json",
    description: "List tournaments the caller can see (paginated). scope=mine|all (all widens only for the admin tier), pageSize ≤ 60, q = name search.",
    query: ["scope", "page", "pageSize", "q"], curated: ["list_tournaments"] },
  { method: "POST", path: "/api/tournaments", tier: "write", group: "tournaments", response: "json",
    description: "Create a tournament (any of the seven types). Body is the full tournament form. A publicSlug another tournament holds: 409 PUBLIC_SLUG_TAKEN.",
    body: tournamentFormSchema, curated: ["create_tournament"] },
  { method: "GET", path: T, tier: "read", group: "tournaments", response: "json",
    description: "Get one tournament with its settings, players count and rounds summary.",
    curated: ["get_tournament"] },
  { method: "PUT", path: T, tier: "write", group: "tournaments", response: "json",
    description: "Update tournament settings (only the fields the body names are written: an omitted field keeps its value, null or \"\" clears it; the body is validated as the stored record with its fields over it, so a partial body such as {rrHostPlayerId} is valid; the type cannot change here), or run an action: setStatus (COMPLETED needs a completed round or an entered result, else 400 code completeNeedsPlayedRound), convertType (to any type of the same family: SWISS/ROUND_ROBIN/WAM/KNOCKOUT or SWISS_TEAM/RR_TEAM/KNOCKOUT_TEAM; without targetType SWISS↔ROUND_ROBIN, SWISS_TEAM↔RR_TEAM; after rounds were played: played rounds kept, unplayed deleted, RR↔Swiss in place, Swiss/RR/WAM→KO appends a KO stage (WAM: cut per group), 409 explained blocks to acknowledge), autoAssignGroups (ROUND_ROBIN with rrMode scheveningen only, else 400; once a round is paired 409 SCHEVENINGEN_GROUPS_SCHEDULE_BOUND). A publicSlug another tournament holds: 409 PUBLIC_SLUG_TAKEN.",
    body: tournamentFormSchema,
    bodyHint: 'Any subset of the tournament form (omitted fields are kept), OR {action:"setStatus", status}, OR {action:"convertType", targetType?: TournamentType, applyRecommendedTiebreaks?: boolean, totalRounds?: number, cutSize?: number, acknowledge?: string[]}, OR {action:"autoAssignGroups"}',
    curated: ["update_tournament", "set_tournament_status", "convert_tournament_type", "auto_assign_groups"] },
  { method: "DELETE", path: T, tier: "write", group: "tournaments", response: "json",
    description: "Delete the tournament and everything in it (owner only). Requires ?confirmSlug=<publicSlug>.",
    body: "none", query: ["confirmSlug"], curated: ["delete_tournament"] },
  { method: "POST", path: "/api/tournaments/import", tier: "write", group: "tournaments", response: "json",
    description: "Create a new tournament from an OpenPairing backup JSON payload.",
    body: backupSchema, curated: ["import_tournament_backup"] },
  { method: "POST", path: "/api/tournaments/import-url", tier: "write", group: "tournaments", response: "json",
    description: "Fetch a FIDE TRF16 file from a public URL (allowlisted hosts, size/time capped) and import it as a new tournament.",
    body: importUrlSchema, curated: ["import_tournament_from_url"] },
  { method: "POST", path: "/api/tournaments/trf-import", tier: "write", group: "tournaments", response: "json",
    description: "Import a tournament from a FIDE TRF16 file (multipart upload, ≤ 1 MB).",
    body: "multipart", bodyHint: IMPORT_FORM_HINT, curated: ["import_tournament_file"] },
  { method: "POST", path: "/api/tournaments/swi-import", tier: "write", group: "tournaments", response: "json",
    description: "Import a tournament from a portal64godwz SWI-XML file (multipart upload, ≤ 1 MB).",
    body: "multipart", bodyHint: IMPORT_FORM_HINT, curated: ["import_tournament_file"] },
  { method: "POST", path: "/api/tournaments/swt-import", tier: "write", group: "tournaments", response: "json",
    description: "Import a tournament from a SwissChess .SWT binary file (multipart upload, ≤ 2 MB; individual and team Swiss / round-robin; an open round imports as in progress). 400 invalidSwtFile with { code, reason, where, expected, whatToDo, details: { code, message, round?, context? } } for a file it cannot read. The tournament is stamped as the file's mirror (MANUAL_UPLOAD) so `POST /api/tournaments/{id}/swt-import` can update it later.",
    body: "multipart", bodyHint: IMPORT_FORM_HINT, curated: ["import_tournament_file"] },
  { method: "POST", path: `${T}/swt-import`, tier: "write", group: "tournaments", response: "json",
    description: "Update THIS tournament from its SwissChess .SWT file (multipart `file`, ≤ 2 MB): it becomes the file's mirror — players matched one-to-one (FIDE id, PKZ, ZPS-member, name + birth date, unique name; never guessed), the file's rounds and results, the tournament's settings kept; a BEFORE_SWT_OVERWRITE backup first. `?preview=1` writes nothing and answers { report, confirmations, warnings }. A file it cannot read: 400 { code, reason, where, expected, whatToDo, details }. A mapping it refuses: 409 SWT_OVERWRITE_AMBIGUOUS / _KIND_MISMATCH / _UNSUPPORTED_TOURNAMENT / _EMPTY with rows, expected, whatToDo (never overridable). Confirmations (class i, `?ack=` or form field `acknowledge`): SWT_OVERWRITE, SWT_OVERWRITE_COMPLETED, SWT_OVERWRITE_OTHER_TOURNAMENT, SWT_OVERWRITE_FILE_BEHIND, SWT_OVERWRITE_REMOVES_LINKED, SWT_OVERWRITE_LEAGUE_DATA (a league division: lineups, reports, postponements go; match dates, venues, remarks carried by round and team pair). Nothing new: 200 { unchanged: true }.",
    body: "multipart", bodyHint: "multipart/form-data: file (the .SWT, required), acknowledge (repeatable, optional)", curated: ["update_tournament_from_swt"] },
  { method: "POST", path: `${T}/copy`, tier: "write", group: "tournaments", response: "json",
    description: "Copy the tournament's settings and players into a new tournament. { test: true }: a test copy (DRAFT, never public / rated / mailed, linked to the original; random results allowed). { test: true, withRounds: true }: also every round, game and result, so the copy continues where the original stands. withRounds without test: 409 COPY_ROUNDS_NEEDS_TEST.",
    body: tournamentCopySchema, curated: ["copy_tournament"] },
  { method: "POST", path: `${T}/split`, tier: "write", group: "tournaments", response: "json",
    description: "Split the tournament into one new tournament per player group or category.",
    bodyHint: '{ splitBy: "group" | "category" }', curated: ["split_tournament"] },
  { method: "POST", path: `${T}/reset`, tier: "write", group: "tournaments", response: "json",
    description: "Delete all rounds, pairings and results, keeping players and settings (auto-backup first).",
    bodyHint: "{ confirmSlug: string } (the tournament's public slug)", curated: ["reset_tournament"] },
  { method: "PUT", path: `${T}/event`, tier: "write", group: "tournaments", response: "json",
    description: "Attach the tournament to an event, or detach it with eventId null.",
    bodyHint: "{ eventId: string | null }", curated: ["attach_tournament_to_event"] },
  { method: "GET", path: `${T}/checklist`, tier: "read", group: "tournaments", response: "json",
    description: "Readiness checklist (missing settings, unpaired players, pending registrations, …).",
    curated: ["get_tournament_checklist"] },
  { method: "GET", path: `${T}/impact-summary`, tier: "read", group: "tournaments", response: "json",
    description: "Counts of what a destructive action on the tournament would remove (rounds, results, players).",
    curated: ["get_impact_summary"] },
  { method: "GET", path: `${T}/opponent-history`, tier: "read", group: "tournaments", response: "json",
    description: "Who played whom so far (colour history included), optionally excluding one round.",
    query: ["excludeRound"], curated: ["get_opponent_history"] },
  { method: "GET", path: `${T}/audit`, tier: "read", group: "tournaments", response: "json",
    description: "Tournament audit log (cursor-paginated, filterable by actor, entity, severity and time range). Uses the mutation guard: read-only foreign arbiters get 403.",
    query: ["cursor", "limit", "from", "to", "severity", "actorKind", "actorUserId", "entityType", "entityId"],
    curated: ["get_audit_log"] },
  { method: "POST", path: `${T}/walkin-slips`, tier: "write", group: "tournaments", response: "json",
    description: "Issue walk-in and access slips (claim code, one-time link, reusable 8-character access code) for all active players, or { playerIds, only: all|selected|missing }; replaces earlier slips.",
    body: accessSlipIssueSchema, curated: ["issue_walkin_slips"] },
  { method: "GET", path: `${T}/walkin-slips`, tier: "read", group: "tournaments", response: "json",
    description: "Which active players hold a valid access slip, and whether slip links are reachable from other devices.",
    curated: [] },
  { method: "DELETE", path: `${T}/walkin-slips`, tier: "write", group: "tournaments", response: "json",
    description: "Revoke access slips: { playerIds } or all; their portal sessions end at once.",
    body: accessSlipRevokeSchema, curated: [] },

  // ── Players ──────────────────────────────────────────────────────────
  { method: "GET", path: `${T}/players`, tier: "read", group: "players", response: "json",
    description: "List all players of the tournament (active and withdrawn).",
    curated: ["list_players", "update_player"] },
  { method: "POST", path: `${T}/players`, tier: "write", group: "players", response: "json",
    description:
      "Add one player. After the start (Swiss) missedRounds [{ roundNumber, result: ZERO_POINT_BYE | HALF_POINT_BYE | BYE }] stores the completed rounds the late entrant missed as byes; a round robin / WAM / knockout adds the player and answers a notice (not paired automatically).",
    body: playerCreateSchema, curated: ["add_player"] },
  { method: "GET", path: `${T}/late-entry`, tier: "read", group: "players", response: "json",
    description:
      "What adding a participant now means: kind (before-start / byes / team-byes / roster / not-paired), the completed rounds a missed-round bye can be given for, the allowed results, the notice. ?entity=team for a team." },
  { method: "GET", path: `${T}/players/{playerId}/missed-rounds`, tier: "read", group: "players", response: "json",
    description: "The completed rounds with the player's bye there (or none) and whether a game was played." },
  { method: "PUT", path: `${T}/players/{playerId}/missed-rounds`, tier: "write", group: "players", response: "json",
    description:
      "Add, change or remove (result null) the missed-round byes of a player in completed rounds (Swiss). FIDE mode: zero or the requested-bye value, else an explained block (breakGlass).",
    body: missedRoundsBodySchema, curated: ["set_player_missed_rounds"] },
  { method: "DELETE", path: `${T}/players`, tier: "write", group: "players", response: "json",
    description:
      "Remove ALL players (only while no game was paired; otherwise the explained block DELETE_ALL_PLAYERS_WITH_GAMES offers withdrawing everyone).",
    body: "none", curated: ["remove_all_players"] },
  { method: "POST", path: `${T}/players/bulk`, tier: "write", group: "players", response: "json",
    description: "Add many players at once.", body: bulkPlayersSchema, curated: ["add_players_bulk"] },
  { method: "PATCH", path: `${T}/players/bulk-active`, tier: "write", group: "players", response: "json",
    description: "Set every player active or inactive.", body: bulkActiveSchema, curated: ["set_all_players_active"] },
  { method: "PATCH", path: `${T}/players/seeding`, tier: "write", group: "players", response: "json",
    description: "Set the starting order / seeding (KNOCKOUT seeds, Swiss starting ranks).",
    body: seedingSchema, curated: ["set_seeding"] },
  { method: "POST", path: `${T}/players/resort`, tier: "write", group: "players", response: "json",
    description:
      "Re-sort starting ranks by rating → FIDE title → name, or randomly. confirmSlug required once rounds exist. Optional sortingDisplay (RATING only, pre-round-1 only): sort by that criterion and save it on the tournament.",
    body: resortBodySchema, curated: ["resort_players"] },
  { method: "POST", path: `${T}/players/move`, tier: "write", group: "players", response: "json",
    description:
      "Move players to another tournament of the same event, at any time: once a side started the explained blocks MOVE_SOURCE_STARTED / MOVE_DEST_STARTED are acknowledged (the source keeps a withdrawn row, the target gets a late entrant; missedRounds for a started target). A WAM group not applied to a returning row its schedule pairs is named in moves[].groupKept.",
    body: movePlayersSchema, curated: ["move_players"] },
  { method: "POST", path: `${T}/players/update-ratings`, tier: "write", group: "players", response: "json",
    description: "Refresh player ratings from an imported rating list.",
    body: updateRatingsSchema, curated: ["update_ratings_from_list"] },
  { method: "POST", path: `${T}/players/reset-rating-snapshot`, tier: "write", group: "players", response: "json",
    description: "Discard the frozen rating snapshot so ratings are re-captured.",
    body: "none", curated: ["reset_rating_snapshot"] },
  { method: "PUT", path: `${T}/players/{playerId}`, tier: "write", group: "players", response: "json",
    description: "Replace a player's full record.", body: playerFormSchema, curated: ["update_player"] },
  { method: "PATCH", path: `${T}/players/{playerId}`, tier: "write", group: "players", response: "json",
    description: "Patch active / group / subgroupId of one player (null unassigns).",
    body: playerPatchSchema, curated: ["patch_player"] },
  { method: "DELETE", path: `${T}/players/{playerId}`, tier: "write", group: "players", response: "json",
    description:
      "Remove one player (only without games; otherwise the explained block DELETE_PLAYER_WITH_GAMES offers withdrawing).",
    body: "none", curated: ["remove_player"] },
  { method: "GET", path: `${T}/players/{playerId}/dwz-history`, tier: "read", group: "players", response: "json",
    description: "DWZ rating history of one player (from the DSB rating database).",
    curated: ["get_player_dwz_history"] },

  // ── Rounds / pairings / results / standings ──────────────────────────
  { method: "POST", path: `${T}/rounds`, tier: "write", group: "rounds", response: "json",
    description: "Generate the next round (SWISS, SWISS_TEAM, KNOCKOUT, KNOCKOUT_TEAM) or the whole schedule (ROUND_ROBIN, RR_TEAM, WAM). Query flags are \"1\" to enable. A refusal answers 409 { error, code, block }; an overridable block (block.overridable) is accepted by repeating the call with ack=<block.ack> (comma-separated for several). engine=BBP_PAIRINGS|JAVAFO pairs this one round with that engine (Swiss systems). manual=1 creates the next round to be paired by hand, for all seven types (SWISS: one bye row per player; ROUND_ROBIN/WAM: an extra round after the schedule; team types: an empty round for PATCH team-pairings; KNOCKOUT: an empty bracket round, double elimination needs bracket=WINNER|LOSER); an unfinished round or a finished schedule is then an acceptable block. preview=1 is the dry run: 200 { ready, previewHash, previewToken, roundNumber, pairingSystem, rounds[] (pairings / teamPairings with boards), scoresBefore, blocks[] (each with acknowledged), refusal } and nothing is written; a body { previewHash, previewToken } (same query) persists exactly that plan or answers 409 PREVIEW_STALE.",
    bodyHint: "optional { acknowledge: [blockCode] } (same as ?ack=); { previewHash, previewToken } commits a preview",
    query: ["force", "manual", "bracket", "unratedLottery", "ack", "engine", "preview"], curated: ["generate_round", "preview_round"] },
  { method: "GET", path: `${T}/rounds/next/readiness`, tier: "read", group: "rounds", response: "json",
    description: "Can the next round be generated? { ready, nextRoundNumber, pairingSystem (the active stage's system the next round is paired as), pairingSystemLabel, blocks: [{ error, code, block }], manual: { ready, blocks } } — every block POST /rounds would answer, the per-type generator's own refusals included (unrated round 1 NO_RATING_FOR_DISPLAY, GROUPS_INCOMPLETE, KO_MATCH_TIED, …; only an engine failure is left to the POST / preview), with reason, consequence, ack and workarounds; `manual` is what a round made by hand (manual=1) would meet; `notices` (same shape plus `teams`) never block: TEAM_SHORT_OF_BOARDS (paired anyway, each board the team cannot staff lost by forfeit), TEAM_NO_ACTIVE_PLAYERS (Swiss / round-robin team not paired). All seven tournament types." },
  { method: "GET", path: R, tier: "read", group: "rounds", response: "json",
    description: "One round with its pairings (individual) or team matches with board pairings (team types).",
    curated: ["get_round"] },
  { method: "PATCH", path: R, tier: "write", group: "rounds", response: "json",
    description: "Enter results (individual types: {results}), board results (team types: {boardResults}), set board line-ups ({boardPlayerUpdates}), reopen a completed round ({action:\"reopen\"}), or complete a stuck round ({action:\"forceComplete\", result?, acknowledge:[\"FORCE_COMPLETE_ROUND\"]}: open games get result, default DOUBLE_FORFEIT; without the acknowledgement a 409 block names the open games).",
    body: roundPatchBody,
    curated: ["enter_results", "enter_board_results", "set_board_lineup", "reopen_round"] },
  { method: "DELETE", path: R, tier: "write", group: "rounds", response: "json",
    description: "Delete the latest round (ROUND_ROBIN / RR_TEAM / WAM delete all rounds). FIDE mode with recorded results requires breakGlass.",
    bodyHint: "optional { breakGlass: true } (irreversibly revokes FIDE mode)", curated: ["delete_round"] },
  { method: "PATCH", path: `${R}/pairings`, tier: "write", group: "rounds", response: "json",
    description: "Manually edit, add or remove pairings of a PAIRED or IN_PROGRESS round in one batch; a game with a result stays as it is (deleting or re-pairing it answers PAIRING_HAS_RESULT); a PENDING or COMPLETED round answers 409 ROUND_NOT_PAIRED. Individual tournaments only (a team tournament answers 400; its matches are edited with PATCH team-pairings).",
    body: batchPairingMutationSchema, curated: ["edit_pairings"] },
  { method: "PATCH", path: `${R}/team-pairings`, tier: "write", group: "rounds", response: "json",
    description: "Team types (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM): add, replace or remove team matches of a PAIRED or IN_PROGRESS round in one batch (awayTeamId null = team bye); the boards are built from the active rosters. KNOCKOUT_TEAM: position orders the bracket slots. A withdrawn team answers the TEAM_WITHDRAWN block (ack reinstates it); deleting or replacing a match with a board result answers PAIRING_HAS_RESULT; a COMPLETED round answers ROUND_NOT_PAIRED.",
    body: teamPairingMutationSchema, bodyHint: "optional acknowledge: [\"TEAM_WITHDRAWN\"], breakGlass: true (FIDE mode)", curated: [] },
  { method: "POST", path: `${R}/pairings/swap-colors`, tier: "write", group: "rounds", response: "json",
    description: "Swap white/black of one pairing.", body: swapColorsSchema, curated: ["swap_colors"] },
  { method: "PUT", path: `${T}/armageddon-bids`, tier: "write", group: "rounds", response: "json",
    description: "Bidding for Black in an Armageddon: enters a player's bid { pairingId, playerId, seconds }, or { pairingId, clear: true } has both bid again. The lower bid gets Black with that time and draw odds; equal bids are decided by lot. Amounts stay hidden until both have bid." },
  { method: "PUT", path: `${T}/bracket-starts`, tier: "write", group: "rounds", response: "json",
    description: "Double elimination with a split start (koAllStartUpper false), before round 1: { upper: [playerId, …] } start in the upper bracket, all other active players in the lower one, at least two each; { upper: null } splits by the seeding again (better half above)." },
  { method: "PUT", path: `${T}/knockout-games`, tier: "write", group: "rounds", response: "json",
    description: "Games per match of one knockout round { round, games, confirm? }, or the formats its matches are played in { round, sections: [{ format: STANDARD|RAPID|BLITZ, timeControl, games, weight }] | null, confirm? }. round: \"2\" final, \"4\" semi-finals, \"8\" …, \"third\", \"grandFinal\", \"loser1\" …; \"encounter\" = the formats of a Swiss encounter. A round with results answers 409 KO_GAMES_CONFIRM until confirm: true. Results are never deleted." },
  { method: "GET", path: `${T}/players/{playerId}/card`, tier: "read", group: "players", response: "json",
    description: "A player's card: name, club or team, ratings at the start, points, wins / draws / losses, the balance per colour, average opponent rating, performance and every game with stage, round, board, opponent, colour and result. All linked stages together." },
  { method: "GET", path: "/api/public/tournaments/{slugOrId}/players/{playerId}/card", tier: "public", group: "public", response: "json",
    description: "The same statistics as the public pages show them: published stages only. 404 for a player the public pages do not name." },
  { method: "PATCH", path: `${R}/pairings/board`, tier: "write", group: "rounds", response: "json",
    description: "Individual rounds: put the table of one game on another board; a knockout match moves with all its games. A taken board: the two tables change places. Not in a COMPLETED round.", body: moveBoardSchema, curated: [] },
  { method: "POST", path: `${R}/fill-random`, tier: "write", group: "rounds", response: "json",
    description: "TEST COPIES ONLY: fill the round's open games with seeded random results (Elo-aware; drawRate default 0.3, forfeitRate 0; knockout matches never level unless avoidTies:false; team types fill every board). overwrite also replaces entered results (never byes). Answers { seed, filled, status }. A real tournament answers 409 FILL_RANDOM_NOT_TEST_COPY, unless an administrator sends realTournament:true: the invented results then count (a backup is taken first). Never send it unasked.",
    body: fillRandomSchema, curated: ["fill_round_random"] },
  { method: "POST", path: `${R}/regenerate`, tier: "write", group: "rounds", response: "json",
    description: "Re-pair a PAIRED round that has no results yet (auto-backup first). keepPaired=true (SWISS): keep hand-paired boards, pair only the rest. Both variants send the pairing notification.",
    body: regenerateRoundSchema, curated: ["regenerate_round"] },
  { method: "POST", path: `${R}/resolve-tied-match`, tier: "write", group: "rounds", response: "json",
    description: "KNOCKOUT / KNOCKOUT_TEAM: declare the winner of a tied match slot (winnerId = player or team id).",
    body: resolveTiedMatchSchema, curated: ["resolve_tied_match"] },
  { method: "PUT", path: `${R}/starting-position`, tier: "write", group: "rounds", response: "json",
    description: "Override the Chess960 starting position of a round.",
    body: startingPositionOverrideSchema, curated: ["set_starting_position"] },
  { method: "GET", path: `${R}/exclusions`, tier: "read", group: "rounds", response: "json",
    description: "Players excluded from pairing in a round.", curated: ["get_round_exclusions"] },
  { method: "PUT", path: `${R}/exclusions`, tier: "write", group: "rounds", response: "json",
    description: "Set players excluded from pairing in a round.",
    body: exclusionPutSchema, curated: ["set_round_exclusions"] },
  { method: "GET", path: `${T}/snapshot/pairings`, tier: "read", group: "rounds", response: "json",
    description: "The current round's pairings as the hall's projector view shows them (the public kiosk's snapshot, for unpublished tournaments too).", curated: [] },
  { method: "GET", path: `${T}/standings`, tier: "read", group: "rounds", response: "json",
    description: "Standings with tiebreak columns, optionally after a given round, for one stage (a single-stage tournament's one stage pairing the type's system without groups: the answer without stageId plus the stages summary), or a specific view.",
    query: ["round", "stageId", "view"], curated: ["get_standings"] },

  // ── Teams ────────────────────────────────────────────────────────────
  { method: "GET", path: `${T}/teams`, tier: "read", group: "teams", response: "json",
    description: "List teams with members (team types).", curated: ["list_teams"] },
  { method: "POST", path: `${T}/teams`, tier: "write", group: "teams", response: "json",
    description:
      "Create a team. After the start of a Swiss team tournament missedRounds [{ roundNumber, result: ZERO_POINT_BYE | BYE }] gives the late team the pairing bye or nothing per completed round.",
    body: teamCreateSchema, curated: ["create_team"] },
  { method: "POST", path: `${T}/teams/sort`, tier: "write", group: "teams", response: "json",
    description: "Re-sort team starting ranks.", body: teamSortSchema, curated: ["sort_teams"] },
  { method: "PATCH", path: `${T}/teams/{teamId}`, tier: "write", group: "teams", response: "json",
    description: "Update a team's name or short name (partial); active: false withdraws the team (never paired again, played matches stay; withdrawnAfterRound = the last round whose results stand, stored only when given — without it the tables infer the cutoff from the team's last appearance; it may be corrected later or cleared with null), active: true reinstates it. In a team round robin with a strike threshold (SVW WTO § 8 (2)) withdrawing, correcting withdrawnAfterRound or reinstating answers an explained 409 naming the treatment first — TEAM_WITHDRAWAL_STRUCK (fewer than the threshold of its matches regularly finished: struck, nothing written) or TEAM_WITHDRAWAL_FORFEIT_REST (its unfinished matches written lost by forfeit), TEAM_REINSTATE_RESULTS_CHANGED (such forfeits changed since) — accepted with acknowledge.",
    body: teamPatchSchema, curated: ["update_team"] },
  { method: "PUT", path: `${T}/teams/{teamId}/club`, tier: "write", group: "teams", response: "json",
    description:
      "Set the league club a team plays for and its number in it (1 = I, 2 = II …); null / null unlinks. Team tournaments only; a club's number is one team per season: 409 clubTeamNumberTaken.",
    body: teamClubSchema, curated: [] },
  { method: "GET", path: `${T}/team-penalties`, tier: "read", group: "teams", response: "json",
    description: "List the point deductions of a league division's teams (match points, board points, reason, decision date, first round shown).",
    body: "none", curated: [] },
  { method: "POST", path: `${T}/team-penalties`, tier: "write", group: "teams", response: "json",
    description:
      "Add a point deduction to a team of a team round robin / team Swiss (league table): match points and / or board points taken off its totals in every table from fromRound on (null: every table), with the reason and decision date; a footnote of the tables.",
    body: teamPenaltySchema, curated: [] },
  { method: "PUT", path: `${T}/team-penalties/{penaltyId}`, tier: "write", group: "teams", response: "json",
    description: "Change a team's point deduction (the same body as the POST).", body: teamPenaltySchema, curated: [] },
  { method: "DELETE", path: `${T}/team-penalties/{penaltyId}`, tier: "write", group: "teams", response: "json",
    description: "Remove a team's point deduction.", body: "none", curated: [] },
  // ── League match facts (team leagues, Phase 3) ──────────────────────
  { method: "GET", path: `${T}/team-matches/{matchId}`, tier: "read", group: "teams", response: "json",
    description: "One team match's facts: date, venue, host club, remarks, postponed marker — own values and the effective ones (own → central round venue → home club's venue → round date). Team tournaments only.",
    curated: [] },
  { method: "PATCH", path: `${T}/team-matches/{matchId}`, tier: "write", group: "teams", response: "json",
    description:
      "Change a team match's facts (only the fields sent): scheduledAt (null = the round's date), venueId (a club venue, stored as a snapshot; null = default), hostClubId, clubRemark, directorRemark. postpone: true with scheduledAt moves an open match as a postponement (original date kept); the division's rules are explained 409 blocks (POSTPONEMENT_LATER_DATE, POSTPONEMENT_SHORT_NOTICE; league season, SVW WTO § 14 (6): POSTPONEMENT_LAST_ROUND, POSTPONEMENT_PAST_NEXT_ROUND) accepted with acknowledge. clearPostponement drops the marker.",
    body: matchFactsPatchSchema, curated: ["postpone_team_match"] },
  { method: "GET", path: `${T}/team-matches/{matchId}/postponements`, tier: "read", group: "teams", response: "json",
    description: "The postponement requests of one team match, newest first.", curated: [] },
  { method: "POST", path: `${T}/team-matches/{matchId}/postponements`, tier: "write", group: "teams", response: "json",
    description:
      "Request a postponement of an open team match to proposedAt (with a reason). 409 for a bye, a decided match or a second open request. The answer names the division's rule blocks the approval will ask for (ruleBlocks). Not available in the offline app.",
    body: postponementRequestSchema, curated: [] },
  { method: "GET", path: `${T}/postponements`, tier: "read", group: "teams", response: "json",
    description: "The postponement requests of a division with their match; open=1: only those waiting for a decision.",
    query: ["open"], curated: [] },
  { method: "PATCH", path: `${T}/postponements/{requestId}`, tier: "write", group: "teams", response: "json",
    description:
      "Act on a postponement request: consent / decline (the opponent's answer), approve / refuse (the director's decision; approve moves the match), withdraw. Approving without consent or against the division's rules is an explained 409 accepted with acknowledge.",
    body: postponementActionSchema, curated: [] },
  // ── League lineups (team leagues, Phase 4) ──────────────────────────
  { method: "GET", path: `${T}/team-matches/{matchId}/lineups`, tier: "read", group: "teams", response: "json",
    description:
      "The lineups of a league match (a division in league mode): per side the team's squad list with appearances, its players outside the list, the stored lineup (with its rule findings) and its rule violations; crossTeamScope season (server) or division (offline app).",
    curated: [] },
  { method: "PUT", path: `${T}/team-matches/{matchId}/lineups/{side}`, tier: "write", group: "teams", response: "json",
    description:
      "Submit one side's lineup (side home / away): entries [{ board, squadEntryId | playerId }]; a board left out stays empty (lost by forfeit). The division's lineup rules are explained 409 blocks (LINEUP_*) accepted with acknowledge (an accepted block is kept as an accepted finding); a player on two boards is refused. Both lineups in: the match's boards are built from them. LINEUP_AFTER_RESULT once a board has a result.",
    body: lineupSubmitSchema, curated: [] },
  { method: "DELETE", path: `${T}/team-matches/{matchId}/lineups/{side}`, tier: "write", group: "teams", response: "json",
    description: "Withdraw one side's lineup of a league match; the match's boards go with it until both lineups are in again.",
    curated: [] },
  // ── League match report (team leagues, Phase 5) ─────────────────────
  { method: "GET", path: `${T}/team-matches/{matchId}/report`, tier: "read", group: "teams", response: "json",
    description: "A league match's report (division in league mode): status OPEN / ENTERED / CONFIRMED / DISPUTED / APPROVED, who entered / confirmed / approved and when, the late flag, the boards with their official score, the captains' disputes and the trail; mode (DIRECT / CONFIRM / DIRECTOR) and findings { home, away } (the lineups' rule findings: rule, stage, board, name, accepted, sanction, sanctionBoards) and sanctions { home, away } (per side the sanction the findings call for: kind ineligible / order, boards, applied).",
    curated: [] },
  { method: "POST", path: `${T}/team-matches/{matchId}/report`, tier: "write", group: "teams", response: "json",
    description:
      "The director's report step: approve (results: corrections, entered and approved at once; without: the report as it stands, every board decided) or official (boards [{ boardPairingId, officialResult | null }]: the official score that counts for standings and team tiebreaks; the result played stays for the DWZ export; clearing it lifts a sanction on those boards, the automatic SVW WTO § 15 (3) one for good) or sanction (side home / away, lift?: the official score one side's findings call for — SVW WTO § 15 (4) an ineligible player: every board lost by forfeit; § 15 (3) Satz 3 a wrong order: the boards of the players nominated too low; § 15 (4) wins; lift clears it; the played results stay for DWZ). Settles the captains' open disputes.",
    body: directorReportSchema, curated: [] },
  { method: "PUT", path: `${T}/teams/{teamId}/participation`, tier: "write", group: "teams", response: "json",
    description:
      "Confirm (confirmed: true) or clear a team's participation in its league season; after the season's participation deadline an explained 409 PARTICIPATION_AFTER_DEADLINE, in a lineup division a team list with fewer regulars than required SQUAD_TOO_FEW_REGULARS (both accepted with acknowledge). The team's officials use PUT /api/league/teams/{teamId}/participation. Not available in the offline app.",
    body: participationSchema, curated: [] },
  { method: "POST", path: `${T}/teams/{teamId}/move`, tier: "write", group: "teams", response: "json",
    description:
      "Move a team to another division of the same league season (targetTournamentId), with its members, officials, club link and squad team numbers (the club's squad list stays valid): the director's correction of the season's placements. Only while neither division has a round (409 TEAM_MOVE_STARTED); a target outside the season, a test copy or no team tournament: 409 TEAM_MOVE_OTHER_SEASON. Write access to both divisions. Not available in the offline app.",
    body: teamMoveSchema, curated: ["move_team"] },
  { method: "PUT", path: `${T}/match-days/{roundNumber}`, tier: "write", group: "rounds", response: "json",
    description:
      "Set a round's match day: dateTime, isCentral (every match at one venue) with centralVenueId; clearMatchDates also drops the own date of the round's matches that are not postponed. Team tournaments only.",
    body: matchDayPutSchema, curated: [] },
  { method: "GET", path: `${T}/draw-numbers`, tier: "read", group: "teams", response: "json",
    description: "The draw numbers (Berger table positions) of a team round robin's teams and the table size.", curated: [] },
  { method: "PUT", path: `${T}/draw-numbers`, tier: "write", group: "teams", response: "json",
    description:
      "Set (mode set, drawNumbers [{ teamId, drawNumber | null }]), draw by lot (mode lot) or clear (mode clear) the draw numbers of a team round robin before its schedule is generated (409 drawNumbersAfterSchedule after). 400 drawNumbersInvalid for a number outside the table or taken twice.",
    body: drawNumbersPutSchema, curated: [] },
  { method: "GET", path: `${T}/fixtures`, tier: "read", group: "teams", response: "json",
    description: "A team division's fixture list in calendar order (effective date and venue, postponed marker) with conflict notices (VENUE_CLASH, TEAM_TWICE_ON_DAY); teamId: one team's matches.",
    query: ["teamId"], curated: ["list_team_fixtures"] },
  { method: "POST", path: `${T}/league-regulation`, tier: "write", group: "settings", response: "json",
    description:
      "Apply a league regulation preset (SVW, HESSEN, NRW, BUNDESLIGA) to a team round robin / team Swiss: its match points, regulation options (withdrawn last, § 15 (6) deduction, strike) and tiebreak order together. HESSEN and NRW are not checked against the regulation in force.",
    body: leagueRegulationSchema, curated: [] },
  { method: "DELETE", path: `${T}/teams/{teamId}`, tier: "write", group: "teams", response: "json",
    description: "Delete a team (only without matches; otherwise DELETE_TEAM_WITH_GAMES offers withdrawing).",
    body: "none", curated: ["delete_team"] },
  { method: "GET", path: `${T}/teams/{teamId}/missed-rounds`, tier: "read", group: "teams", response: "json",
    description: "The completed rounds with the team's bye there (or none) and whether it played (Swiss team)." },
  { method: "PUT", path: `${T}/teams/{teamId}/missed-rounds`, tier: "write", group: "teams", response: "json",
    description: "Give a team the pairing bye (BYE) or nothing (ZERO_POINT_BYE / null) for completed rounds it missed (Swiss team).",
    body: missedRoundsBodySchema },
  { method: "PUT", path: `${T}/teams/{teamId}/members`, tier: "write", group: "teams", response: "json",
    description: "Replace a team's member list / board order.",
    body: memberAssignmentSchema, curated: ["set_team_members"] },
  { method: "GET", path: `${T}/team-registrations`, tier: "read", group: "teams", response: "json",
    description: "List team registrations, optionally by status. Uses the mutation guard: read-only foreign arbiters get 403.", query: ["status"],
    curated: ["list_team_registrations"] },
  { method: "PATCH", path: `${T}/team-registrations/{registrationId}`, tier: "write", group: "teams", response: "json",
    description: "Approve or reject a team registration. Approving after the start of a Swiss team tournament: missedRounds [{ roundNumber, result: ZERO_POINT_BYE | BYE }] as for create team; a team round robin / knockout answers a notice (not paired automatically).",
    body: teamRegistrationApprovalSchema, curated: ["review_team_registration"] },

  // ── Stages / subgroups / WAM groups ──────────────────────────────────
  { method: "GET", path: `${T}/stages`, tier: "read", group: "stages", response: "json",
    description: "List the tournament's stages (multi-stage pipelines).", curated: ["list_stages"] },
  { method: "POST", path: `${T}/stages`, tier: "write", group: "stages", response: "json",
    description: "Create a stage. Under FIDE mode a non-Swiss stage answers 409 STAGE_FIDE_MODE (breakGlass: true revokes FIDE mode).", body: stageCreateSchema, curated: ["create_stage"] },
  { method: "PUT", path: `${T}/stages/reorder`, tier: "write", group: "stages", response: "json",
    description: "Reorder stages.", body: stageReorderSchema, curated: ["reorder_stages"] },
  { method: "POST", path: `${T}/stages/from-preset`, tier: "write", group: "stages", response: "json",
    description: "Replace ALL stages with a preset pipeline. Under FIDE mode 409 STAGE_FIDE_MODE (breakGlass: true revokes FIDE mode).", body: fromPresetSchema, curated: ["apply_stage_preset"] },
  { method: "GET", path: `${T}/follow-ups`, tier: "read", group: "stages", response: "json",
    description: "Further stages (finals) of a tournament: the table so far as places per group, the rules place -> stage, the stages, and who was transferred." },
  { method: "POST", path: `${T}/follow-ups`, tier: "write", group: "stages", response: "json",
    description: "Add a further stage to the tournament, empty until the transfer. It is listed and addressed as a part of the tournament; its settings are changed like any tournament's under the returned id.", body: followUpCreateSchema },
  { method: "PUT", path: `${T}/follow-ups`, tier: "write", group: "stages", response: "json",
    description: "Save the rules: places from..to (per group; to null = to the end) go to a stage or are eliminated (targetId null); best: N takes only the N best of these places across the groups, by points of the possible ones.", body: followUpRulesSchema },
  { method: "POST", path: `${T}/follow-ups/transfer`, tier: "write", group: "stages", response: "json",
    description: "Put the entrants into the further stages. `assignments` names everybody who goes on. Repeatable until a stage has a round; 409 while this tournament is not finished.", body: followUpTransferSchema },
  { method: "PUT", path: `${T}/swiss-groups`, tier: "write", group: "stages", response: "json",
    description: "Split an individual Swiss into `count` groups (1 = one field), each paired on its own with its own table: STRENGTH (stronger half in A), MIXED (equally strong) or MANUAL (`members`: player id -> group index). 409 once a round exists.", body: swissGroupsSchema },
  { method: "PATCH", path: `${T}/stages/{stageId}`, tier: "write", group: "stages", response: "json",
    description: "Update a stage.", body: stageUpdateSchema, curated: ["update_stage"] },
  { method: "DELETE", path: `${T}/stages/{stageId}`, tier: "write", group: "stages", response: "json",
    description: "Delete a stage.", body: "none", curated: ["delete_stage"] },
  { method: "GET", path: `${T}/stages/{stageId}/qualifiers`, tier: "read", group: "stages", response: "json",
    description: "Preview who qualifies from a stage (returns a previewHash for close_stage).",
    curated: ["preview_stage_qualifiers"] },
  { method: "POST", path: `${T}/stages/{stageId}/close`, tier: "write", group: "stages", response: "json",
    description: "Close a stage and advance its qualifiers (needs the previewHash from the qualifiers preview). A playoff stage under FIDE mode answers 409 STAGE_FIDE_MODE (breakGlass: true revokes FIDE mode).",
    body: stageCloseSchema, bodyHint: "optional { breakGlass: true } (irreversibly revokes FIDE mode)", curated: ["close_stage"] },
  { method: "POST", path: `${T}/stages/{stageId}/reopen`, tier: "write", group: "stages", response: "json",
    description: "Reopen a closed stage.", body: "none", curated: ["reopen_stage"] },
  { method: "GET", path: `${T}/subgroups`, tier: "read", group: "stages", response: "json",
    description: "List subgroups.", curated: ["list_subgroups"] },
  { method: "POST", path: `${T}/subgroups`, tier: "write", group: "stages", response: "json",
    description: "Create a subgroup.", body: subgroupNameSchema, curated: ["create_subgroup"] },
  { method: "PATCH", path: `${T}/subgroups/{subgroupId}`, tier: "write", group: "stages", response: "json",
    description: "Rename a subgroup.", body: subgroupNameSchema, curated: ["rename_subgroup"] },
  { method: "DELETE", path: `${T}/subgroups/{subgroupId}`, tier: "write", group: "stages", response: "json",
    description: "Delete a subgroup.", body: "none", curated: ["delete_subgroup"] },
  { method: "PUT", path: `${T}/subgroups/{subgroupId}/players`, tier: "write", group: "stages", response: "json",
    description: "Replace a subgroup's members.", body: subgroupMembersSchema, curated: ["set_subgroup_members"] },
  { method: "GET", path: `${T}/wam-groups`, tier: "read", group: "stages", response: "json",
    description: "WAM: the players of the group draw with rating, rating boost (counts for the draw only), club and group, and the group size." },
  { method: "POST", path: `${T}/wam-groups`, tier: "write", group: "stages", response: "json",
    description: "WAM: split players into groups before generating. SEQUENTIAL fills groups by rating from the top and keeps players of one club apart where a swap with a neighbouring group allows it; SERPENTINE | RANDOM; or the finished `groups`.",
    body: wamGroupsCreateSchema, curated: ["create_wam_groups"] },
  { method: "DELETE", path: `${T}/wam-groups`, tier: "write", group: "stages", response: "json",
    description: "WAM: remove all groups.", body: "none", curated: ["clear_wam_groups"] },

  // ── Settings ─────────────────────────────────────────────────────────
  { method: "GET", path: `${T}/tiebreaks`, tier: "read", group: "settings", response: "json",
    description: "Tiebreak configuration.", curated: ["get_tournament_settings"] },
  { method: "PUT", path: `${T}/tiebreaks`, tier: "write", group: "settings", response: "json",
    description: "Replace the tiebreak configuration.", body: tiebreakConfigPutSchema, curated: ["set_tournament_settings"] },
  { method: "GET", path: `${T}/categories`, tier: "read", group: "settings", response: "json",
    description: "Category configuration (age / rating / school-grade categories).", curated: ["get_tournament_settings"] },
  { method: "PUT", path: `${T}/categories`, tier: "write", group: "settings", response: "json",
    description: "Replace the category configuration (types AGE, AGE_MIN, RATING, GRADE: Player.klassenstufe in minValue..maxValue).", body: categoryConfigPutSchema, curated: ["set_tournament_settings"] },
  { method: "GET", path: `${T}/forbidden-pairs`, tier: "read", group: "settings", response: "json",
    description: "Forbidden pairings (players that must not meet).", curated: ["get_tournament_settings"] },
  { method: "PUT", path: `${T}/forbidden-pairs`, tier: "write", group: "settings", response: "json",
    description: "Replace the forbidden pairings.", body: forbiddenPairsPutSchema, curated: ["set_tournament_settings"] },
  { method: "GET", path: `${T}/prizes`, tier: "read", group: "settings", response: "json",
    description: "Place prize configuration (category prizes: GET categories, prizeAmounts).", curated: ["get_tournament_settings"] },
  { method: "PUT", path: `${T}/prizes`, tier: "write", group: "settings", response: "json",
    description: "Replace the place prizes; optional categoryPrizes set the prizes of the named categories.", body: prizeConfigListSchema, curated: ["set_tournament_settings"] },
  { method: "GET", path: `${T}/schedule`, tier: "read", group: "settings", response: "json",
    description: "Round schedule (dates / times).", curated: ["get_tournament_settings"] },
  { method: "PUT", path: `${T}/schedule`, tier: "write", group: "settings", response: "json",
    description: "Replace the round schedule.", body: schedulePutSchema, curated: ["set_tournament_settings"] },
  { method: "GET", path: `${T}/report-layouts`, tier: "read", group: "settings", response: "json",
    description: "List saved report column layouts, optionally for one report type.", query: ["reportType"],
    curated: ["list_report_layouts"] },
  { method: "POST", path: `${T}/report-layouts`, tier: "write", group: "settings", response: "json",
    description: "Save a report column layout.", body: createReportLayoutSchema, curated: ["create_report_layout"] },
  { method: "GET", path: `${T}/report-layouts/{layoutId}`, tier: "read", group: "settings", response: "json",
    description: "Get one saved report layout.", curated: [] },
  { method: "PATCH", path: `${T}/report-layouts/{layoutId}`, tier: "write", group: "settings", response: "json",
    description: "Update a saved report layout.", body: updateReportLayoutSchema, curated: ["update_report_layout"] },
  { method: "DELETE", path: `${T}/report-layouts/{layoutId}`, tier: "write", group: "settings", response: "empty",
    description: "Delete a saved report layout.", body: "none", curated: ["delete_report_layout"] },

  // ── Operations ───────────────────────────────────────────────────────
  { method: "GET", path: `${T}/registrations`, tier: "read", group: "operations", response: "json",
    description: "List online registrations, optionally by status.", query: ["status"], curated: ["list_registrations"] },
  { method: "PATCH", path: `${T}/registrations/{registrationId}`, tier: "write", group: "operations", response: "json",
    description: "Approve or reject one registration (may e-mail the registrant). Approving after the start (Swiss): missedRounds as for add player.",
    body: playerRegistrationApprovalSchema, curated: ["review_registration"] },
  { method: "POST", path: `${T}/registrations/bulk`, tier: "write", group: "operations", response: "json",
    description: "Approve or reject many registrations. An approval is all or nothing: a refusal (e.g. 409 ENTRY_TOURNAMENT_COMPLETED) or failure approves nobody. Approving after the start (Swiss): one set of missedRounds [{ roundNumber, result: ZERO_POINT_BYE | HALF_POINT_BYE | BYE }] for every approved entrant, as for add player; a round robin / WAM / knockout answers a notice.", body: bulkRegistrationActionSchema,
    curated: ["review_registrations_bulk"] },
  { method: "POST", path: `${T}/waitlist`, tier: "write", group: "operations", response: "json",
    description: "The waiting list of a full tournament: { action: 'promote', registrationId } gives one entry a free place (mails them), { action: 'order', ids } writes the order of all waiting entries. 409 when no place is free or the list changed.", body: waitlistActionSchema },
  { method: "GET", path: `${T}/clock`, tier: "read", group: "operations", response: "json",
    description: "The round clock of the current round with the server's time: { now, clock: { round, startsAt, graceMinutes, pausedAt } | null }." },
  { method: "POST", path: `${T}/clock`, tier: "write", group: "operations", response: "json",
    description: "Set or run a round's clock: { action: 'set', round, startsAt, graceMinutes }, 'shift' (minutes), 'pause', 'resume' or 'start' (now). The end of the grace period scores no game.", body: clockActionSchema },
  { method: "GET", path: `${T}/hall`, tier: "read", group: "operations", response: "json",
    description: "The hall plan with the players at each board of the current round." },
  { method: "PUT", path: `${T}/hall`, tier: "write", group: "operations", response: "json",
    description: "Replace the hall plan: { rooms: [{ id, name, width, height, items }] }, lengths in units of 10 cm, x / y the middle of a piece.", body: hallLayoutSchema },
  { method: "GET", path: `${T}/cards`, tier: "read", group: "operations", response: "binary",
    description: "Name badges or table cards as a PDF (A4, cut lines). Query: kind = badges | tables | numbers, width, height (mm), perPage, round, from, to, players (starting ranks, comma separated)." },
  { method: "GET", path: `${T}/player-reports`, tier: "read", group: "operations", response: "json",
    description: "What players reported for their game: delays, cancelled games, withdrawals; with the reasons, which only the arbiter sees." },
  { method: "PATCH", path: `${T}/player-reports/{reportId}`, tier: "write", group: "operations", response: "json",
    description: "Answer a report: { action: 'confirm', result? } (a cancelled game needs its result) or { action: 'undo' }. A withdrawn player is reinstated with the player route first.", body: reportDecisionSchema },
  { method: "GET", path: `${T}/score-sheets`, tier: "read", group: "operations", response: "json",
    description: "The players' score sheets: moves entered, confirmed (public) or not, a result differing from the official one, the ids of the photos." },
  { method: "GET", path: `${T}/score-sheets/photos/{photoId}`, tier: "read", group: "operations", response: "binary",
    description: "A photo of a score sheet (only the player and the arbiter see it)." },
  { method: "DELETE", path: `${T}/score-sheets/photos/{photoId}`, tier: "write", group: "operations", response: "json",
    description: "Delete a photo of a score sheet; the moves stay." },
  { method: "GET", path: `${T}/survey`, tier: "read", group: "operations", response: "json",
    description: "The survey after the tournament: questions, number of answers and, from five answers on, averages, distribution and texts per question. Never who took part." },
  { method: "PUT", path: `${T}/survey`, tier: "write", group: "operations", response: "json",
    description: "Write the survey's questions: { questions: [{ id, kind: stars | choice | text, text, options? }] }. 409 once somebody has answered.", body: surveySchema },
  { method: "POST", path: `${T}/survey/send`, tier: "write", group: "operations", response: "json",
    description: "Mail the survey to the participants of a finished, published tournament now; each address once. Answers { sent, skipped, failed }." },
  { method: "GET", path: `${T}/survey/export`, tier: "read", group: "operations", response: "text",
    description: "The survey's results as CSV, per question (409 below five answers)." },
  { method: "GET", path: "/api/hall-templates", tier: "read", group: "operations", response: "json",
    description: "The caller's own hall plan templates." },
  { method: "POST", path: "/api/hall-templates", tier: "write", group: "operations", response: "json",
    description: "Keep a hall plan as a template of the caller; the same name replaces it.", body: hallTemplateSchema },
  { method: "DELETE", path: "/api/hall-templates/{templateId}", tier: "write", group: "operations", response: "json",
    description: "Delete one of the caller's hall plan templates." },
  { method: "GET", path: `${P}/clock`, tier: "public", group: "operations", response: "json",
    description: "Public: the round clock of the current round with the server's time." },
  { method: "GET", path: `${P}/hall`, tier: "public", group: "operations", response: "json",
    description: "Public: the hall plan with the players at each board of the current round." },
  { method: "PATCH", path: `${T}/fees/{playerId}`, tier: "write", group: "operations", response: "json",
    description: "A player's entry fee: { action: 'paid', method: CASH | TRANSFER } (issues the receipt), 'refunded', 'open', or 'receipt' (cancels the receipt and issues a new one). Issued receipts are never changed.", body: paymentSchema },
  { method: "GET", path: `${T}/receipts/{receiptId}`, tier: "read", group: "operations", response: "binary",
    description: "A receipt or its cancellation as PDF." },
  { method: "GET", path: `${T}/check-ins`, tier: "read", group: "operations", response: "json",
    description: "Check-in status of every player.", curated: ["list_check_ins"] },
  { method: "POST", path: `${T}/check-ins/manual`, tier: "write", group: "operations", response: "json",
    description: "Check a player in manually (idempotent upsert; repeating it is a no-op). There is no check-out.", body: manualCheckInSchema, curated: ["check_in_player"] },
  { method: "POST", path: `${T}/check-ins/mark-absent`, tier: "write", group: "operations", response: "json",
    description: "Mark every player who has not checked in as absent (inactive).", body: "none",
    curated: ["mark_absent_players"] },
  { method: "POST", path: `${T}/check-ins/scan`, tier: "write", group: "operations", response: "json",
    description: "Check a player in from a scanned QR payload.", body: checkInScanSchema, curated: [] },
  { method: "GET", path: `${T}/result-submissions`, tier: "read", group: "operations", response: "json",
    description: "Player-submitted results awaiting review, optionally for one round.", query: ["roundNumber"],
    curated: ["list_result_submissions"] },
  { method: "PATCH", path: `${T}/result-submissions/{submissionId}`, tier: "write", group: "operations", response: "json",
    description: "Approve or reject a player-submitted result.", body: resultSubmissionApprovalSchema,
    curated: ["review_result_submission"] },
  { method: "GET", path: `${T}/disputes`, tier: "read", group: "operations", response: "json",
    description: "Result disputes, newest first, optionally by status (PENDING | RESOLVED | REJECTED).",
    query: ["status"], curated: ["list_disputes"] },
  { method: "PATCH", path: `${T}/disputes/{disputeId}`, tier: "write", group: "operations", response: "json",
    description: "Resolve or reject a result dispute (may change the result).", body: disputeResolutionSchema,
    curated: ["resolve_dispute"] },
  { method: "POST", path: `${T}/invite-token`, tier: "write", group: "operations", response: "json",
    description: "Create or rotate the registration invite token.", body: "none", curated: ["create_invite_token"] },
  { method: "DELETE", path: `${T}/invite-token`, tier: "write", group: "operations", response: "json",
    description: "Revoke the registration invite token.", body: "none", curated: ["revoke_invite_token"] },
  { method: "POST", path: `${T}/notify-completed`, tier: "write", group: "operations", response: "json",
    description: "Send the tournament-completed mail (link to the personal reports in the portal) now, to every player email not mailed yet. Any of the seven types; COMPLETED only (409 TOURNAMENT_NOT_COMPLETED), published only (409 TOURNAMENT_NOT_PUBLISHED), never for a test copy (409 TEST_COPY_NO_MAIL). Answers { sent, skipped, failed }.",
    body: "none" },
  { method: "GET", path: `${T}/collaborators`, tier: "read", group: "operations", response: "json",
    description: "List co-arbiters with their permission level.", curated: ["list_collaborators"] },
  { method: "POST", path: `${T}/collaborators`, tier: "write", group: "operations", response: "json",
    description: "Add a co-arbiter (owner only).", body: addCollaboratorSchema, curated: ["add_collaborator"] },
  { method: "PUT", path: `${T}/collaborators/{collaboratorId}`, tier: "write", group: "operations", response: "json",
    description: "Change a co-arbiter's permission level.", body: updateCollaboratorSchema,
    curated: ["update_collaborator"] },
  { method: "DELETE", path: `${T}/collaborators/{collaboratorId}`, tier: "write", group: "operations", response: "json",
    description: "Remove a co-arbiter.", body: "none", curated: ["remove_collaborator"] },
  { method: "GET", path: "/api/users/search", tier: "read", group: "operations", response: "json",
    description: "Search user accounts by name or e-mail (to add collaborators).",
    query: ["q", "limit", "offset", "excludeIds"], curated: ["search_users"] },

  // ── Exports / backups ────────────────────────────────────────────────
  { method: "GET", path: `${T}/export/trf`, tier: "read", group: "exports", response: "text",
    description: "FIDE TRF export, optionally for one stage. `check=1` returns JSON listing players missing birth date, FIDE ID or federation (FIDE does not rate them) instead of the file.", query: ["stageId", "check"], curated: ["export_trf"] },
  { method: "GET", path: `${T}/export/formats`, tier: "read", group: "exports", response: "binary",
    description: "FIDE rating files of a tournament with several formats: one TRF per format with only that format's rated games (no forfeits, tiebreak or Armageddon games). `check=1` returns JSON { afterDecision, files: [{ format, fileName, games, rounds, missing, unrated }] }. `afterDecision=1` includes games played after the match was decided (FIDE waiver).", query: ["format", "check", "afterDecision"] },
  { method: "GET", path: `${T}/export/dwz`, tier: "read", group: "exports", response: "text",
    description: "DSB DWZ rating report XML.", curated: ["export_dwz_xml"] },
  { method: "GET", path: `${T}/export/swt`, tier: "read", group: "exports", response: "binary",
    description: "SwissChess .SWT file (experimental) of a Swiss / round-robin tournament, individual or team, open round included; pipelines need `stageId`. WAM: a zip with one file per group, or `group=<name>` for one. Knockout types → 400. `check=1` returns JSON { files: [{ fileName, group?, notes }] } instead of the file.",
    query: ["stageId", "group", "check"], curated: ["export_swt"] },
  { method: "GET", path: `${T}/export/excel`, tier: "read", group: "exports", response: "binary",
    description: "Excel workbook of reports (standings, pairings, crosstable, progress table, …).",
    query: ["type", "round", "reports", "bulk"], curated: ["export_excel"] },
  { method: "GET", path: `${T}/export/rating-report`, tier: "read", group: "exports", response: "binary",
    description: "Rating report workbook (.xlsx).", curated: ["export_rating_report"] },
  { method: "GET", path: `${T}/export/backup`, tier: "read", group: "exports", response: "json",
    description: "Full tournament backup JSON (download).", curated: ["export_backup"] },
  { method: "GET", path: `${T}/backups`, tier: "read", group: "exports", response: "json",
    description: "List stored backups (automatic and manual).", curated: ["list_backups"] },
  { method: "POST", path: `${T}/backups`, tier: "write", group: "exports", response: "json",
    description: "Create a manual backup now.", body: "none", curated: ["create_backup"] },
  { method: "GET", path: `${T}/backups/{backupId}`, tier: "read", group: "exports", response: "json",
    description: "Download one stored backup.", curated: ["get_backup"] },
  { method: "POST", path: `${T}/backups/{backupId}`, tier: "write", group: "exports", response: "json",
    description: "Restore the tournament from a stored backup (replaces current data; a BEFORE_RESTORE backup is taken first). A test copy's backup over a real tournament: 409 RESTORE_TEST_COPY_OVER_REAL, never overridable — import it as a new tournament instead.", body: "none",
    curated: ["restore_backup"] },
  { method: "DELETE", path: `${T}/backups/{backupId}`, tier: "write", group: "exports", response: "json",
    description: "Delete a stored backup.", body: "none", curated: ["delete_backup"] },
  { method: "POST", path: `${T}/restore`, tier: "write", group: "exports", response: "json",
    description: "Restore the tournament from an uploaded backup payload (replaces current data; a BEFORE_RESTORE backup is taken first). Another tournament's backup: 409 RESTORE_OTHER_TOURNAMENT naming both, accepted with `acknowledge: [\"RESTORE_OTHER_TOURNAMENT\"]` in the body (or ?ack=); profile links are restored only onto the tournament the backup was taken of. A test copy's backup over a real tournament: 409 RESTORE_TEST_COPY_OVER_REAL, never overridable — import it as a new tournament instead.",
    body: backupSchema, curated: ["restore_from_payload"] },

  // ── Broadcast ────────────────────────────────────────────────────────
  { method: "GET", path: `${T}/broadcast/sources`, tier: "read", group: "broadcast", response: "json",
    description: "List live-broadcast sources (Lichess, DGT LiveChess, PGN URL, uploads).",
    curated: ["list_broadcast_sources"] },
  { method: "POST", path: `${T}/broadcast/sources`, tier: "write", group: "broadcast", response: "json",
    description: "Add a broadcast source.", body: broadcastSourceSchema, curated: ["create_broadcast_source"] },
  { method: "PATCH", path: `${T}/broadcast/sources/{sourceId}`, tier: "write", group: "broadcast", response: "json",
    description: "Update a broadcast source.", body: broadcastSourceUpdateSchema, curated: ["update_broadcast_source"] },
  { method: "DELETE", path: `${T}/broadcast/sources/{sourceId}`, tier: "write", group: "broadcast", response: "json",
    description: "Delete a broadcast source and its ingested games.", body: "none", curated: ["delete_broadcast_source"] },
  { method: "GET", path: `${T}/broadcast/games`, tier: "read", group: "broadcast", response: "json",
    description: "Ingested broadcast games, optionally for one round.", query: ["roundId"],
    curated: ["list_broadcast_games"] },
  { method: "POST", path: `${T}/broadcast/games/{gameId}/match`, tier: "write", group: "broadcast", response: "json",
    description: "Manually match a broadcast game to a pairing.", body: broadcastManualMatchSchema,
    curated: ["match_broadcast_game"] },
  { method: "POST", path: `${T}/broadcast/test-connection`, tier: "write", group: "broadcast", response: "json",
    description: "Test a broadcast source configuration without saving it.", body: broadcastTestConnectionSchema,
    curated: ["test_broadcast_connection"] },
  { method: "POST", path: `${T}/broadcast/upload`, tier: "write", group: "broadcast", response: "json",
    description: "Upload PGN text into the tournament's PGN-upload source.",
    body: "multipart", bodyHint: 'multipart/form-data with field "file" (PGN), or the raw PGN text as body',
    curated: ["upload_broadcast_pgn"] },

  // ── Online play (docs/plans/online-play.md) ──────────────────────────
  { method: "GET", path: `${T}/online`, tier: "read", group: "broadcast", response: "json",
    description: "Online play overview: every round with the boards a start would start, and every online game.",
    curated: [] },
  { method: "POST", path: `${T}/online/rounds/{roundNumber}/start`, tier: "write", group: "broadcast", response: "json",
    description: "Start a round's online games (clocks run at once); pairingId / boardPairingId restarts one board.",
    body: onlineStartSchema, curated: [] },
  { method: "PATCH", path: `${T}/online/games/{gameId}`, tier: "write", group: "broadcast", response: "json",
    description: "Arbiter control of one online game: pause, resume, set-clocks, adjudicate, abort, restart.",
    body: arbiterControlSchema, curated: [] },
  { method: "GET", path: `${T}/online/games/{gameId}/chat`, tier: "read", group: "broadcast", response: "json",
    description: "Chat messages of one online game.", curated: [] },
  { method: "POST", path: `${T}/online/games/{gameId}/chat`, tier: "write", group: "broadcast", response: "json",
    description: "Post an arbiter message into an online game's chat.", body: onlineChatSchema, curated: [] },
  { method: "GET", path: `${T}/online/games/{gameId}/pgn`, tier: "read", group: "broadcast", response: "text",
    description: "One online game as PGN (with clock comments).", curated: [] },

  // ── Images ───────────────────────────────────────────────────────────
  { method: "GET", path: `${T}/images`, tier: "read", group: "images", response: "json",
    description: "List tournament images (player and arbiter uploads) with moderation status.",
    curated: ["list_tournament_images"] },
  { method: "POST", path: `${T}/images`, tier: "write", group: "images", response: "json",
    description: "Upload an image to the tournament gallery.",
    body: "multipart", bodyHint: 'multipart/form-data: file (image), kind?, caption?', curated: [] },
  { method: "PATCH", path: `${T}/images/{imageId}`, tier: "write", group: "images", response: "json",
    description: "Moderate an image (approve / hide / caption).", body: imagePatchSchema,
    curated: ["moderate_tournament_image"] },
  { method: "DELETE", path: `${T}/images/{imageId}`, tier: "write", group: "images", response: "json",
    description: "Delete an image.", body: "none", curated: ["delete_tournament_image"] },
  { method: "POST", path: `${T}/description/upload`, tier: "write", group: "images", response: "json",
    description: "Upload an image for the tournament description; returns its URL.",
    body: "multipart", bodyHint: 'multipart/form-data with field "file" (image)', curated: [] },

  // ── Events ───────────────────────────────────────────────────────────
  { method: "GET", path: "/api/events", tier: "read", group: "events", response: "json",
    description: "List events (own events; all events for the admin tier), paginated.",
    query: ["page", "pageSize", "q"], curated: ["list_events"] },
  { method: "POST", path: "/api/events", tier: "write", group: "events", response: "json",
    description: "Create an event (groups several tournaments). Without a publicSlug one is generated; a publicSlug another event holds (or takes meanwhile): 409 slugAlreadyInUse (details.field publicSlug).", body: eventFormSchema, curated: ["create_event"] },
  { method: "GET", path: "/api/events/{id}", tier: "read", group: "events", response: "json",
    description: "Get one event with its tournaments.", curated: ["get_event", "update_event"] },
  { method: "PUT", path: "/api/events/{id}", tier: "write", group: "events", response: "json",
    description: "Update an event. A publicSlug another event holds: 409 slugAlreadyInUse (details.field publicSlug).", body: eventFormSchema, curated: ["update_event"] },
  { method: "DELETE", path: "/api/events/{id}", tier: "write", group: "events", response: "json",
    description: "Delete an event (tournaments are detached, not deleted).", body: "none", curated: ["delete_event"] },
  { method: "GET", path: "/api/events/{id}/eligible-tournaments", tier: "read", group: "events", response: "json",
    description: "Tournaments that can be attached to the event.", curated: ["list_event_eligible_tournaments"] },
  { method: "POST", path: "/api/league/seasons/{id}/rollover", tier: "write", group: "events", response: "json",
    description:
      "Season rollover of a league season (kind LEAGUE_SEASON) under SVW WTO § 11: preview: true answers the plan (per division the teams that stay, are promoted or relegated, the sizes and relegation counts; substitutions, reprieves, notices; refusals as codes). Otherwise a plan without refusals creates the next season (event, divisions with their settings, teams with their club, participation unconfirmed; carryOfficials and carrySquads default on: officials and the clubs' squad lists as PENDING entries; the officials are mailed) — new rows only; refusals: 409 with the plan. Inputs: relegationTargets { teamId: divisionId } where a division has several below it; declinedPromotions (§ 11 (4): the place passes to the next team; a Nachrücker declining makes the division above relegate one fewer); declinedReprieves (§ 11 (4) S. 3: a team kept up that waives staying); relegatedIn { divisionId: n } (teams coming down from outside the season, § 11 (1)/(2)); placements [{ teamId, divisionId | null }] (the director's final placement; null = does not enter); tieDecisions { divisionId: [teamId, …] } (the order of tied teams, resolving ZONE_UNDECIDED). Withdrawn teams are relegated in addition (§ 11 (3)); relegationMax caps a target-size relegation.",
    body: seasonRolloverSchema, curated: ["create_next_season"] },

  { method: "GET", path: "/api/league/seasons/{id}/calendar", tier: "read", group: "events", response: "json",
    description: "The season calendar of a league season: each division's match days (date per round, central rounds and their venue), the venues of the season's clubs, the conflict notices over the season's fixtures.",
    curated: [] },
  { method: "PUT", path: "/api/league/seasons/{id}/calendar", tier: "write", group: "events", response: "json",
    description:
      "Apply the season calendar: divisions [{ tournamentId, matchDays [{ roundNumber, dateTime, isCentral?, centralVenueId? }] }] replace the listed divisions' calendars (a round not listed loses its date). Refused while a tournament of the season is checked out to the offline app.",
    body: seasonCalendarPutSchema, curated: [] },

  { method: "GET", path: "/api/league/seasons/{id}/squads", tier: "read", group: "events", response: "json",
    description: "The squad lists of a league season: its settings, its clubs with their teams per division, the entries (clubId: one club) with their appearances this season. Not available in the offline app.",
    query: ["clubId"], curated: [] },
  { method: "POST", path: "/api/league/seasons/{id}/squads", tier: "write", group: "events", response: "json",
    description:
      "Add a squad entry to a club's list (after its last, or at rank): the person (name and identity keys), teamNumber (regular of club team N), reserveTeamNumber + reserveRank (reserve of another club team, SVW WTO § 12 (3)), isGuest, validFrom / validUntil, approve. A team's list = its regulars in rank order, then its reserves. Explained 409s accepted with acknowledge: SQUAD_AFTER_DEADLINE (before round 1), SQUAD_WINDOW_CLOSED (from round 1, outside the division's change window), SQUAD_LIST_TOO_LONG, SQUAD_TOO_MANY_TEAMS, SQUAD_RESERVE_NOT_HIGHER, SQUAD_TOO_MANY_GUESTS, SQUAD_TOP_BOARDS_RATING, SQUAD_MOVE_AFTER_START.",
    body: squadEntryCreateSchema, curated: [] },
  { method: "PATCH", path: "/api/league/seasons/{id}/squads/{entryId}", tier: "write", group: "events", response: "json",
    description: "Change a squad entry (only the fields sent, teams included); status APPROVED / REJECTED / PENDING is the director's decision (a decision on a late entry is mailed). The team-list rules and the change window answer explained 409s as for the POST.",
    body: squadEntryPatchSchema, curated: [] },
  { method: "DELETE", path: "/api/league/seasons/{id}/squads/{entryId}", tier: "write", group: "events", response: "json",
    description: "Delete a squad entry (the ranks below move up); an entry that played is refused (SQUAD_ENTRY_FIELDED: end its validity instead).",
    curated: [] },
  { method: "PUT", path: "/api/league/seasons/{id}/squads/order", tier: "write", group: "events", response: "json",
    description: "A club's squad list in a new rank order: entryIds (every entry of the club once). Once a team's division started, a changed order within its list is SQUAD_MOVE_AFTER_START (SVW WTO § 12 (2)).",
    body: squadOrderSchema, curated: [] },
  { method: "GET", path: "/api/league/seasons/{id}/squad-settings", tier: "read", group: "events", response: "json",
    description: "A league season's squad settings: the squad and participation deadlines (the list rules are the divisions' leagueSquadRules).",
    curated: [] },
  { method: "PUT", path: "/api/league/seasons/{id}/squad-settings", tier: "write", group: "events", response: "json",
    description: "Change a league season's squad settings (only the fields sent; null clears a rule).",
    body: squadSettingsSchema, curated: [] },

  // ── Captain and club accounts (team leagues, Phase 5) ───────────────
  // Scoped grants (tier player, see the tier rule at the top): the route's
  // own guard decides — an official of the team, an admin of the club, or for
  // the team officials routes the division's director or a club admin of the
  // team's club. Granting / revoking is destructive for API tokens (derived
  // from scope.ts). Online only.
  { method: "GET", path: "/api/league/me", tier: "player", group: "teams", response: "json",
    description: "The caller's league roles: the teams they are an official of (division, season, club, roles) and the clubs they administer.", curated: [] },
  { method: "GET", path: "/api/league/teams/{teamId}", tier: "player", group: "teams", response: "json",
    description: "A team as its officials see it: division settings, roles, the matches with their report state (awaitsYourAnswer). Team officials only.", curated: [] },
  { method: "PUT", path: "/api/league/teams/{teamId}/participation", tier: "player", group: "teams", response: "json",
    description:
      "Confirm (confirmed: true) or clear the team's participation in its league season, by a captain / deputy of the team or an admin of its club the team is delegated to. After the participation deadline or with too few regulars on the team's list: 409 (only the director accepts).",
    body: participationSchema, curated: [] },
  { method: "GET", path: "/api/league/teams/{teamId}/matches/{matchId}", tier: "player", group: "teams", response: "json",
    description: "One match of the team as its officials see it: facts, the own lineup and squad, the opponent's lineup as released (names only), the rule findings of the own lineup and (with its names) the opponent's, boards, the report and the actions allowed, the trail, postponement requests.", curated: [] },
  { method: "PUT", path: "/api/league/teams/{teamId}/matches/{matchId}/lineup", tier: "player", group: "teams", response: "json",
    description: "A captain / deputy submits the team's lineup (entries [{ board, squadEntryId | playerId }]). A class-i rule violation: under the division's violation mode WARN (SVW WTO default) the lineup is accepted, its findings stored and answered (findings [{ rule, board }]), the director mailed; under HOLD stored as an open block for the director (openBlocks, no boards). A class-ii one and a player on no list of the club (409 lineupNotOnClubList) refuse.",
    body: lineupSubmitSchema, curated: [] },
  { method: "POST", path: "/api/league/teams/{teamId}/matches/{matchId}/report", tier: "player", group: "teams", response: "json",
    description: "A captain / deputy's report step: enter { results } (every board; flagged late after the entry window), confirm or dispute { reason, boards [{ boardPairingId, claimedResult }] } (DISPUTED). By the division's report mode an entry is CONFIRMED by rule at once (DIRECT; only a dispute remains), awaits the other side's confirmation (CONFIRM) or the director's approval (DIRECTOR; ENTERED). Nobody confirms their own entry.",
    body: captainReportSchema, curated: [] },
  { method: "POST", path: "/api/league/teams/{teamId}/matches/{matchId}/postponements", tier: "player", group: "teams", response: "json",
    description: "A captain / deputy asks to postpone a match of the team to proposedAt.", body: postponementRequestSchema, curated: [] },
  { method: "PATCH", path: "/api/league/teams/{teamId}/matches/{matchId}/postponements/{requestId}", tier: "player", group: "teams", response: "json",
    description: "A captain / deputy answers a postponement request: consent / decline (the side that did not ask), withdraw (the asking side).", body: postponementActionSchema, curated: [] },
  { method: "GET", path: "/api/league/teams/{teamId}/officials", tier: "player", group: "teams", response: "json",
    description: "A team's officials and open invitations; addresses only for the division's director and the club's admins (canManage).", curated: [] },
  { method: "POST", path: "/api/league/teams/{teamId}/officials", tier: "player", group: "teams", response: "json",
    description: "Invite a team official by e-mail (role CAPTAIN / DEPUTY / MAIL_RECIPIENT). Guard: the division's director or a club admin of the team's club (never the club's creator as such); refused while the division is checked out. 409 alreadyOfficial, 429 inviteRateLimited / inviteInviterRateLimited.",
    body: teamOfficialInviteSchema, curated: [] },
  { method: "DELETE", path: "/api/league/teams/{teamId}/officials/{officialId}", tier: "player", group: "teams", response: "json",
    description: "Remove a team official (the account stays). Guard: the division's director, or a club admin of the team's club when the director delegated the team.", body: "none", curated: [] },
  { method: "DELETE", path: "/api/league/teams/{teamId}/officials/invites/{inviteId}", tier: "player", group: "teams", response: "json",
    description: "Revoke an open team-official invitation. Guard: the division's director, or a club admin of the team's club when the director delegated the team.", body: "none", curated: [] },
  { method: "GET", path: "/api/league/clubs/{id}/officials", tier: "player", group: "events", response: "json",
    description: "A club's admins and open invitations. Guard: the club's admins and the admin tier (never the club's creator as such).", curated: [] },
  { method: "POST", path: "/api/league/clubs/{id}/officials", tier: "player", group: "events", response: "json",
    description: "Invite a club admin by e-mail. Guard: the club's admins and the admin tier; the club's creator as such: 403 clubAdminsByAdmins.", body: clubOfficialInviteSchema, curated: [] },
  { method: "DELETE", path: "/api/league/clubs/{id}/officials/{officialId}", tier: "player", group: "events", response: "json",
    description: "Remove a club admin (the account stays); the invitations they sent that are still open are revoked. Guard: the club's admins and the admin tier.", body: "none", curated: [] },
  { method: "DELETE", path: "/api/league/clubs/{id}/officials/invites/{inviteId}", tier: "player", group: "events", response: "json",
    description: "Revoke an open club-admin invitation. Guard: the club's admins and the admin tier.", body: "none", curated: [] },

  // ── League clubs (team leagues) ──────────────────────────────────────
  { method: "GET", path: "/api/league/clubs", tier: "read", group: "events", response: "json",
    description: "List league clubs (every organizer's), paginated; q searches name, short name and club code (ZPS).",
    query: ["q", "page", "pageSize"], curated: [] },
  { method: "POST", path: "/api/league/clubs", tier: "player", group: "events", response: "json",
    description: "Create a league club (name, short name, DSB club code, contact, website). Any account, one per month (409 clubMonthlyLimit; no limit for admins); the creator becomes its admin and a member.", body: leagueClubSchema, curated: [] },
  { method: "GET", path: "/api/league/clubs/{id}", tier: "read", group: "events", response: "json",
    description: "One league club with its venues and the teams it fields; canEdit = the caller may change it.", curated: [] },
  { method: "PUT", path: "/api/league/clubs/{id}", tier: "write", group: "events", response: "json",
    description: "Update a league club (its creator or the admin tier).", body: leagueClubSchema, curated: [] },
  { method: "DELETE", path: "/api/league/clubs/{id}", tier: "write", group: "events", response: "json",
    description: "Delete a league club and its venues; a club that fields a team: 409 clubHasTeams.", body: "none", curated: [] },
  { method: "POST", path: "/api/league/clubs/{id}/venues", tier: "write", group: "events", response: "json",
    description: "Add a venue to a club; without number the next free one; a taken number: 409.", body: clubVenueSchema, curated: [] },
  { method: "PUT", path: "/api/league/clubs/{id}/venues/{venueId}", tier: "write", group: "events", response: "json",
    description: "Update a club's venue.", body: clubVenueSchema, curated: [] },
  { method: "DELETE", path: "/api/league/clubs/{id}/venues/{venueId}", tier: "write", group: "events", response: "json",
    description: "Delete a club's venue.", body: "none", curated: [] },

  // ── Club rating (docs/plans/club-rating.md) ──────────────────────────
  { method: "GET", path: "/api/league/clubs/{id}/rating", tier: "player", group: "events", response: "json",
    description: "A club's own rating: its settings and the ranked tables (one per time control, or one for all). Guard: the club's members with a linked account and its admins.", curated: [] },
  { method: "PUT", path: "/api/league/clubs/{id}/rating", tier: "player", group: "events", response: "json",
    description: "Set a club's rating rules: start value, K-factor, one rating per time control or a combined one with weights, and when a game outside tournaments counts. The ratings are recomputed from all games. Guard: the club's admins.", body: clubRatingSettingsSchema, curated: [] },
  { method: "POST", path: "/api/league/clubs/{id}/members", tier: "player", group: "events", response: "json",
    description: "Add a member to a club. Guard: the club's admins.", body: clubMemberSchema, curated: [] },
  { method: "PUT", path: "/api/league/clubs/{id}/members/{memberId}", tier: "player", group: "events", response: "json",
    description: "Update a club member; active: true takes back one who had left. Guard: the club's admins.", body: clubMemberSchema, curated: [] },
  { method: "DELETE", path: "/api/league/clubs/{id}/members/{memberId}", tier: "player", group: "events", response: "json",
    description: "Remove a club member: deleted without games, else marked as left (the games keep counting for the opponents). Guard: the club's admins.", body: "none", curated: [] },
  { method: "POST", path: "/api/league/clubs/{id}/join-requests", tier: "player", group: "events", response: "json",
    description: "Ask to join a club, with an optional message; its admins get a mail. One open request per account and club.", body: clubJoinRequestSchema, curated: [] },
  { method: "DELETE", path: "/api/league/clubs/{id}/join-requests", tier: "player", group: "events", response: "json",
    description: "Withdraw the own open request to join a club.", body: "none", curated: [] },
  { method: "POST", path: "/api/league/clubs/{id}/join-requests/{requestId}/decision", tier: "player", group: "events", response: "json",
    description: "Accept or decline a request to join; memberId links an existing member without an account instead of adding one. The requester gets a mail. Guard: the club's admins.", body: clubJoinDecisionSchema, curated: [] },
  { method: "POST", path: "/api/league/clubs/{id}/members/{memberId}/invite", tier: "player", group: "events", response: "json",
    description: "A new single-use link (14 days) with which a member links their account; an earlier link stops working. Guard: the club's admins.", body: "none", curated: [] },
  { method: "POST", path: "/api/league/clubs/{id}/tournaments", tier: "write", group: "events", response: "json",
    description: "Create a tournament of the club (SWISS, ROUND_ROBIN or KNOCKOUT) with the chosen members as its players, seeded by the club's rating; membersOnly keeps it off every public page. Guard: a club admin whose account may run tournaments.", body: clubEventSchema, curated: [] },
  { method: "POST", path: "/api/league/clubs/{id}/rating-tournaments", tier: "player", group: "events", response: "json",
    description: "Make a tournament one of the club's; countsForRating says whether its games count. A tournament belongs to one club at most: 409 tournamentTaken. Guard: a club admin who may also edit the tournament.", body: clubTournamentSchema, curated: [] },
  { method: "PATCH", path: "/api/league/clubs/{id}/rating-tournaments/{tournamentId}", tier: "player", group: "events", response: "json",
    description: "Switch whether a club tournament counts for the club's rating. Guard: the club's admins.", body: clubTournamentUpdateSchema, curated: [] },
  { method: "DELETE", path: "/api/league/clubs/{id}/rating-tournaments/{tournamentId}", tier: "player", group: "events", response: "json",
    description: "Take a tournament out of the club (the tournament stays). Guard: the club's admins.", body: "none", curated: [] },
  { method: "PUT", path: "/api/league/clubs/{id}/rating-tournaments/{tournamentId}/players", tier: "player", group: "events", response: "json",
    description: "Say which club member a tournament player is (memberId null: none; auto: match by identity again). Guard: the club's admins.", body: clubTournamentPlayerSchema, curated: [] },
  { method: "POST", path: "/api/league/clubs/{id}/games", tier: "player", group: "events", response: "json",
    description: "Enter a game against another member of the club, outside a tournament; the club's rule says when it counts. Guard: a member with a linked account.", body: clubGameSchema, curated: [] },
  { method: "PUT", path: "/api/league/clubs/{id}/games/{gameId}", tier: "player", group: "events", response: "json",
    description: "Correct a member game; revision = the version read (409 gameChanged). Guard: who entered it while it is open, the club's admins at any time.", body: clubGameEditSchema, curated: [] },
  { method: "DELETE", path: "/api/league/clubs/{id}/games/{gameId}", tier: "player", group: "events", response: "json",
    description: "Delete a member game. Guard: as the correction.", body: "none", curated: [] },
  { method: "POST", path: "/api/league/clubs/{id}/games/{gameId}/decision", tier: "player", group: "events", response: "json",
    description: "Confirm, dispute or reject a member game; a disputed game does not count until an admin decides. Guard: the opponent or a club admin, by the club's rule.", body: clubGameDecisionSchema, curated: [] },

  // ── Rating lists ─────────────────────────────────────────────────────
  { method: "GET", path: "/api/rating-lists", tier: "player", group: "rating_lists", response: "json",
    description: "List imported rating lists (DWZ / FIDE / custom); nonEmpty=1 hides empty lists.",
    query: ["nonEmpty"], curated: ["list_rating_lists"] },
  { method: "POST", path: "/api/rating-lists", tier: "write", group: "rating_lists", response: "json",
    description: "Import a FIDE rating list (JSON body) or upload a rating-list file (multipart).",
    body: fideImportSchema,
    bodyHint: 'JSON: FIDE import options. Alternatively multipart/form-data: file, type, format ("csv"|…), mapping (JSON column mapping) — upload branch reachable only via call_api',
    curated: ["import_fide_rating_list"] },
  { method: "DELETE", path: "/api/rating-lists/{id}", tier: "write", group: "rating_lists", response: "json",
    description: "Delete a rating list.", body: "none", curated: ["delete_rating_list"] },
  { method: "GET", path: "/api/rating-lists/search", tier: "player", group: "rating_lists", response: "json",
    description: "Search players in the rating lists (DWZ / FIDE lookup).",
    query: ["q", "club", "type", "limit", "offset"], curated: ["search_rating_list"] },

  // ── Admin ────────────────────────────────────────────────────────────
  { method: "GET", path: "/api/admin/users", tier: "admin", group: "admin", response: "json",
    description: "List user accounts.", curated: ["list_users"] },
  { method: "POST", path: "/api/admin/users", tier: "admin", group: "admin", response: "json",
    description: "Create a user account.", body: adminUserCreateSchema, curated: ["create_user"] },
  { method: "PATCH", path: "/api/admin/users/{id}", tier: "admin", group: "admin", response: "json",
    description: "Update a user (role changes into/out of the admin tier need SUPER_ADMIN).",
    body: adminUserPatchSchema, curated: ["update_user"] },
  { method: "DELETE", path: "/api/admin/users/{id}", tier: "admin", group: "admin", response: "json",
    description: "Delete a user account.", body: "none", curated: ["delete_user"] },
  { method: "POST", path: "/api/admin/users/{id}/reset-password", tier: "admin", group: "admin", response: "json",
    description: "Reset a user's password (e-mails a link, or returns it when SMTP is not configured).",
    body: "none", curated: ["reset_user_password"] },
  { method: "GET", path: "/api/admin/users/{id}/tokens", tier: "admin", group: "admin", response: "json",
    description: "List a user's personal API tokens.", curated: [] },
  { method: "DELETE", path: "/api/admin/users/{id}/tokens/{tokenId}", tier: "admin", group: "admin", response: "json",
    description: "Revoke a user's personal API token.", body: "none", curated: [] },
  { method: "GET", path: "/api/admin/jobs", tier: "admin", group: "admin", response: "json",
    description: "List background job runs, optionally by kind.", query: ["kind", "limit"], curated: ["list_jobs"] },
  { method: "GET", path: "/api/admin/jobs/{id}", tier: "admin", group: "admin", response: "json",
    description: "One job run with its output tail.", curated: ["get_job"] },
  { method: "POST", path: "/api/admin/jobs/dwz-sync", tier: "admin", group: "admin", response: "json",
    description: "Start a DSB DWZ list sync job.", body: "none", curated: ["run_admin_job"] },
  { method: "POST", path: "/api/admin/jobs/fide-sync", tier: "admin", group: "admin", response: "json",
    description: "Start a FIDE rating list sync job.", body: fideSyncJobSchema, curated: ["run_admin_job"] },
  { method: "POST", path: "/api/admin/jobs/db-backup", tier: "admin", group: "admin", response: "json",
    description: "Start a database backup job.", body: "none", curated: ["run_admin_job"] },
  { method: "POST", path: "/api/admin/jobs/backup-purge", tier: "super_admin", group: "admin", response: "json",
    description: "Start a job purging old backups.", body: "none", curated: ["purge_backups"] },
  { method: "POST", path: "/api/admin/clubs/refresh", tier: "admin", group: "admin", response: "json",
    description: "Start a club directory refresh job.", body: "none", curated: ["run_admin_job"] },
  { method: "POST", path: "/api/admin/clubs/coordinates", tier: "admin", group: "admin", response: "json",
    description: "Upload club geo-coordinates (CSV file).",
    body: "multipart", bodyHint: 'multipart/form-data with field "file" (CSV)', curated: [] },
  { method: "POST", path: "/api/admin/rankings/refresh", tier: "admin", group: "admin", response: "json",
    description: "Start a rankings refresh job.", body: "none", curated: ["run_admin_job"] },
  { method: "POST", path: "/api/admin/milestones/backfill", tier: "admin", group: "admin", response: "json",
    description: "Start a rating-milestones backfill job.", body: "none", curated: ["run_admin_job"] },
  { method: "POST", path: "/api/admin/percentiles/backfill", tier: "admin", group: "admin", response: "json",
    description: "Start a rating-percentiles backfill job.", body: percentileBackfillSchema, curated: ["run_admin_job"] },
  { method: "GET", path: "/api/admin/system", tier: "super_admin", group: "admin", response: "json",
    description: "System status (versions, disk, queues, configuration).", curated: ["get_system_status"] },
  { method: "GET", path: "/api/admin/settings", tier: "super_admin", group: "admin", response: "json",
    description: "Runtime settings (notify.adminEnabled: admin alerts on/off) with the value in effect and its source (database or environment).",
    curated: [] },
  { method: "PUT", path: "/api/admin/settings", tier: "super_admin", group: "admin", response: "json",
    description: "Set a runtime setting ({ key, value }; value null = back to the environment default); audited, a no-op writes nothing. notify.adminEnabled=false silences the admin alerts (5xx, job failures, new users, daily digest).",
    body: appSettingPutSchema, curated: [] },
  { method: "GET", path: "/api/admin/ingest-feeds", tier: "super_admin", group: "admin", response: "json",
    description: "List rating-list ingest feeds.", curated: ["list_ingest_feeds"] },
  { method: "POST", path: "/api/admin/ingest-feeds", tier: "super_admin", group: "admin", response: "json",
    description: "Create an ingest feed.", body: ingestFeedCreateSchema, curated: ["create_ingest_feed"] },
  { method: "PATCH", path: "/api/admin/ingest-feeds/{id}", tier: "super_admin", group: "admin", response: "json",
    description: "Update an ingest feed.", body: ingestFeedUpdateSchema, curated: ["update_ingest_feed"] },
  { method: "DELETE", path: "/api/admin/ingest-feeds/{id}", tier: "super_admin", group: "admin", response: "json",
    description: "Delete an ingest feed.", body: "none", curated: ["delete_ingest_feed"] },
  { method: "POST", path: "/api/admin/ingest-feeds/{id}/sync", tier: "super_admin", group: "admin", response: "json",
    description: "Run an ingest feed now.", body: "none", curated: ["sync_ingest_feed"] },

  // ── Me ───────────────────────────────────────────────────────────────
  { method: "GET", path: "/api/me/profile", tier: "player", group: "me", response: "json",
    description: "The caller's own profile.", curated: ["get_my_profile"] },
  { method: "PATCH", path: "/api/me/profile", tier: "player", group: "me", response: "json",
    description: "Update the caller's own profile.", body: profileUpdateSchema, curated: ["update_my_profile"] },
  { method: "GET", path: "/api/me/aliases", tier: "player", group: "me", response: "json",
    description: "Player-profile aliases claimed by the caller.", curated: ["list_my_aliases"] },
  { method: "POST", path: "/api/me/aliases", tier: "write", group: "me", response: "json",
    description: "Claim a player-profile alias (arbiter/admin accounts only).", body: aliasClaimSchema,
    curated: ["claim_alias"] },
  { method: "DELETE", path: "/api/me/aliases/{id}", tier: "player", group: "me", response: "json",
    description: "Remove one of the caller's aliases.", body: "none", curated: ["remove_alias"] },
  { method: "GET", path: "/api/me/aliases/suggest", tier: "read", group: "me", response: "json",
    description: "Suggested player-profile aliases for the caller (arbiter/admin accounts only).",
    curated: ["suggest_aliases"] },
  { method: "GET", path: "/api/me/tokens", tier: "player", group: "me", response: "json",
    description: "The caller's personal API tokens (never the secret).", curated: ["list_my_tokens"] },
  { method: "DELETE", path: "/api/me/tokens/{id}", tier: "player", group: "me", response: "json",
    description: "Revoke one of the caller's API tokens.", body: "none", curated: ["revoke_my_token"] },

  // ── Public: tournaments ──────────────────────────────────────────────
  { method: "GET", path: "/api/public/tournaments", tier: "public", group: "public", response: "json",
    description: "Public tournament directory (paginated, filterable).",
    query: ["q", "status", "type", "dateFrom", "dateTo", "sort", "page", "pageSize"],
    curated: ["list_public_tournaments"] },
  { method: "GET", path: "/api/public/tournaments/map", tier: "public", group: "public", response: "json",
    description: "Public tournaments with venue coordinates for the map.", query: ["q", "status", "type"], curated: [] },
  { method: "GET", path: `${P}/info.json`, tier: "public", group: "public", response: "json",
    description: "Public tournament metadata (type, status, rounds, venue).",
    curated: ["get_public_tournament", "get_public_standings"] },
  { method: "GET", path: `${P}/tournament.json`, tier: "public", group: "public", response: "json",
    description: "Full public tournament bundle: info, players, schedule, standings, pairings and bracket or crosstable.",
    curated: ["get_public_tournament"] },
  { method: "GET", path: `${P}/standings.json`, tier: "public", group: "public", response: "json",
    description: "Public standings, optionally after a round or for a category (a grouped stage: one table per group).", query: ["round", "category"],
    curated: [] },
  { method: "GET", path: `${P}/pairings.json`, tier: "public", group: "public", response: "json",
    description: "Public pairings of a round (default: active / latest paired round).", query: ["round"],
    curated: ["get_public_pairings"] },
  { method: "GET", path: `${P}/crosstable.json`, tier: "public", group: "public", response: "json",
    description: "Public crosstable (not for KNOCKOUT types; a grouped stage: one per group).", curated: ["get_public_crosstable"] },
  { method: "GET", path: `${P}/bracket.json`, tier: "public", group: "public", response: "json",
    description: "Public knockout bracket (KNOCKOUT / KNOCKOUT_TEAM only).", curated: ["get_public_bracket"] },
  { method: "GET", path: `${P}/players.json`, tier: "public", group: "public", response: "json",
    description: "Public list of active players.", curated: ["get_public_players"] },
  { method: "GET", path: `${P}/players/{playerId}/player.json`, tier: "public", group: "public", response: "json",
    description: "Public detail of one player in the tournament (games, score, performance).",
    curated: ["get_public_player"] },
  { method: "GET", path: `${P}/push/targets`, tier: "public", group: "public", response: "json",
    description: "Players (with team names) and teams the \"Notify me\" follow picker offers; 404 when web push is off.",
    curated: [] },
  { method: "GET", path: `${P}/fixtures.json`, tier: "public", group: "public", response: "json",
    description: "Public fixture list of a team tournament: every match with date, venue, postponed marker and remarks in calendar order; teamId: one team's.",
    query: ["teamId"], curated: [] },
  { method: "GET", path: "/api/public/events/{slug}/clubs/{clubId}/fixtures.json", tier: "public", group: "public", response: "json",
    description: "Public fixture list of a club across a season's published divisions; homeOnly=1: its home matches only.",
    query: ["homeOnly"], curated: [] },
  { method: "GET", path: `${P}/division.json`, tier: "public", group: "public", response: "json",
    description: "Public page of a league division: the combined table (zones, tiebreak columns, deduction notes, crosstable cells), the round-by-round progress and the fixtures by match day; 404 for a tournament that is not a league division.",
    curated: [] },
  { method: "GET", path: `${P}/statistics.json`, tier: "public", group: "public", response: "json",
    description: "Player statistics of a league division: top scorers, best percentage with the minimum games, best per board.",
    curated: [] },
  { method: "GET", path: `${P}/matches/{matchId}`, tier: "public", group: "public", response: "json",
    description: "Public match card of one league match: teams, date, venue, boards and results by the division's release flags.",
    curated: [] },
  { method: "GET", path: `${P}/teams/{teamId}`, tier: "public", group: "public", response: "json",
    description: "Public page of a league team: its place in the table, its squad with appearances, points, percentage and performance, its fixtures.",
    curated: [] },
  { method: "GET", path: "/api/public/events/{slug}/league.json", tier: "public", group: "public", response: "json",
    description: "Ligenplan of a league season: the published divisions as a tree with leader, rounds counted, next match day, promotion / relegation links.",
    curated: [] },
  { method: "GET", path: "/api/public/events/{slug}/statistics.json", tier: "public", group: "public", response: "json",
    description: "Player statistics of a league season across its published divisions: top scorers and best percentage.",
    curated: [] },
  { method: "GET", path: "/api/public/events/{slug}/clubs/{clubId}/club.json", tier: "public", group: "public", response: "json",
    description: "A club of a league season: its teams and divisions, venues, website and its players' statistics across its teams (no contact data).",
    curated: [] },
  { method: "GET", path: `${P}/schedule.json`, tier: "public", group: "public", response: "json",
    description: "Public round schedule.", curated: ["get_public_schedule"] },
  { method: "GET", path: `${P}/games.pgn`, tier: "public", group: "public", response: "text",
    description: "All games (or one round) as PGN.", query: ["round"], curated: ["get_public_games_pgn"] },
  { method: "GET", path: `${P}/audit`, tier: "public", group: "public", response: "json",
    description: "Public audit trail of the tournament.",
    query: ["cursor", "limit", "from", "to", "severity", "actorKind", "actorUserId", "entityType", "entityId"],
    curated: ["get_public_audit"] },
  { method: "GET", path: `${P}/images`, tier: "public", group: "public", response: "json",
    description: "Approved public gallery images.", curated: [] },
  { method: "GET", path: `${P}/broadcast/snapshot`, tier: "public", group: "public", response: "json",
    description: "Live broadcast snapshot; pass the last seen rev for a cheap not-modified answer.", query: ["rev"],
    curated: [] },
  { method: "GET", path: `${P}/snapshot/standings`, tier: "public", group: "public", response: "json",
    description: "Kiosk standings snapshot (individual; a grouped stage: one table per group).", query: ["round", "category"], curated: ["get_public_standings"] },
  { method: "GET", path: `${P}/snapshot/team-standings`, tier: "public", group: "public", response: "json",
    description: "Kiosk team standings snapshot (team types; a grouped stage: one table per group).", query: ["round"], curated: ["get_public_standings"] },
  { method: "GET", path: `${P}/snapshot/pairings`, tier: "public", group: "public", response: "json",
    description: "Kiosk pairings snapshot.", query: ["round"], curated: [] },
  { method: "GET", path: `${P}/snapshot/crosstable`, tier: "public", group: "public", response: "json",
    description: "Kiosk crosstable snapshot (a grouped stage: one per group).", curated: [] },
  { method: "GET", path: `${P}/snapshot/ko-bracket`, tier: "public", group: "public", response: "json",
    description: "Kiosk knockout bracket snapshot.", curated: [] },
  { method: "GET", path: `${P}/snapshot/games`, tier: "public", group: "public", response: "json",
    description: "Kiosk games snapshot.", curated: [] },
  { method: "GET", path: `${P}/snapshot/latest`, tier: "public", group: "public", response: "json",
    description: "Kiosk latest-results snapshot.", query: ["limit"], curated: [] },
  { method: "GET", path: `${P}/snapshot/matchday`, tier: "public", group: "public", response: "json",
    description: "Kiosk match day of a league division: the round on show as public match cards (another tournament: variant unsupported).", query: ["round"], curated: [] },
  { method: "GET", path: "/api/public/events/{slug}", tier: "public", group: "public", response: "json",
    description: "Public event page data with its tournaments.", curated: ["get_public_event"] },
  { method: "GET", path: "/api/public/arbiters/{slugOrId}/stats", tier: "public", group: "public", response: "json",
    description: "Public arbiter profile statistics.", curated: ["get_arbiter_profile"] },
  { method: "GET", path: "/api/public/arbiters/{slugOrId}/tournaments", tier: "public", group: "public", response: "json",
    description: "Public tournaments run by an arbiter (paginated, filterable).",
    query: ["q", "status", "type", "dateFrom", "dateTo", "sort", "page", "pageSize"],
    curated: ["get_arbiter_profile"] },

  // ── Public: feeds ────────────────────────────────────────────────────
  { method: "GET", path: "/api/public/stats", tier: "public", group: "public", response: "json",
    description: "Platform-wide public statistics.", curated: ["get_public_feed"] },
  { method: "POST", path: "/api/public/geo/nearest", tier: "public", group: "public", response: "json",
    description: "The German postal code nearest to { lat, lng } (or null). Computed locally, nothing is stored.", body: nearestSchema },
  { method: "GET", path: "/api/public/activity", tier: "public", group: "public", response: "json",
    description: "Recent public activity feed.", curated: ["get_public_feed"] },
  { method: "GET", path: "/api/public/highlights", tier: "public", group: "public", response: "json",
    description: "Recent game highlights.", curated: ["get_public_feed"] },
  { method: "GET", path: "/api/public/leaderboards", tier: "public", group: "public", response: "json",
    description: "Public leaderboards.", curated: ["get_public_feed"] },
  { method: "GET", path: "/api/public/live-standings", tier: "public", group: "public", response: "json",
    description: "Live standings of running public tournaments.", curated: ["get_public_feed"] },

  // ── Public: players / rankings ───────────────────────────────────────
  { method: "GET", path: `${PL}/rankings.json`, tier: "public", group: "public", response: "json",
    description: "DWZ / Elo ranking list with regional, age and sex filters.",
    query: ["type", "lv", "bezirk", "state", "city", "club", "verein", "federation", "sex", "ageBracket", "includeInactive", "page"],
    curated: ["get_ranking_dataset"] },
  { method: "GET", path: `${PL}/movers.json`, tier: "public", group: "public", response: "json",
    description: "Biggest rating gains / losses in a time window.", query: ["type", "window", "direction", "limit"],
    curated: ["get_ranking_dataset"] },
  { method: "GET", path: `${PL}/milestones.json`, tier: "public", group: "public", response: "json",
    description: "Players who recently crossed a rating milestone.",
    query: ["type", "threshold", "lv", "bezirk", "state", "sex", "includeCensored", "page"],
    curated: ["get_ranking_dataset"] },
  { method: "GET", path: `${PL}/percentile-map.json`, tier: "public", group: "public", response: "json",
    description: "Rating percentile map.", query: ["type", "lv", "bezirk", "state", "sex"],
    curated: ["get_ranking_dataset"] },
  { method: "GET", path: `${PL}/perf-gap.json`, tier: "public", group: "public", response: "json",
    description: "Players performing far above / below their rating.",
    query: ["ageBracket", "lv", "bezirk", "state", "sex", "page"], curated: ["get_ranking_dataset"] },
  { method: "GET", path: `${PL}/talents.json`, tier: "public", group: "public", response: "json",
    description: "Fastest-improving young players.",
    query: ["type", "window", "ageBracket", "lv", "bezirk", "state", "sex", "page"], curated: ["get_ranking_dataset"] },
  { method: "GET", path: `${PL}/talent-index.json`, tier: "public", group: "public", response: "json",
    description: "Age-adjusted talent index.", query: ["type", "ageBracket", "lv", "bezirk", "state", "sex", "page"],
    curated: ["get_ranking_dataset"] },
  { method: "GET", path: `${PL}/rankings-export.json`, tier: "public", group: "public", response: "json",
    description: "Full ranking export (JSON).",
    query: ["type", "lv", "bezirk", "state", "city", "club", "verein", "federation", "sex", "ageBracket", "includeInactive"],
    curated: [] },
  { method: "GET", path: `${PL}/rankings-export.csv`, tier: "public", group: "public", response: "text",
    description: "Full ranking export (CSV).",
    query: ["type", "lv", "bezirk", "state", "city", "club", "verein", "federation", "sex", "ageBracket", "includeInactive"],
    curated: [] },
  { method: "GET", path: `${PL}/export.json`, tier: "public", group: "public", response: "json",
    description: "Player search export (JSON).", query: ["q", "club", "type", "limit", "offset"], curated: [] },
  { method: "GET", path: `${PL}/search`, tier: "public", group: "public", response: "json",
    description: "Public player search.", query: ["q", "club", "type", "limit", "offset"], curated: [] },
  { method: "GET", path: "/api/public/dwz/search", tier: "public", group: "public", response: "json",
    description: "Public DWZ player search.", query: ["q", "club", "limit", "offset"], curated: [] },

  // ── Public: clubs ────────────────────────────────────────────────────
  { method: "GET", path: "/api/public/clubs", tier: "public", group: "public", response: "json",
    description: "Public club directory (paginated).", query: ["page", "pageSize", "sort"], curated: ["list_public_clubs"] },
  { method: "GET", path: "/api/public/clubs/{slugOrId}", tier: "public", group: "public", response: "json",
    description: "Public club detail.", curated: [] },
  { method: "GET", path: "/api/public/clubs/{slugOrId}/export.json", tier: "public", group: "public", response: "json",
    description: "Export of one club's data (members, ratings).", curated: [] },
  { method: "GET", path: "/api/public/clubs/export.json", tier: "public", group: "public", response: "json",
    description: "Export of the club directory.", query: ["sort"], curated: [] },
  { method: "GET", path: "/api/public/clubs/map", tier: "public", group: "public", response: "json",
    description: "Clubs with coordinates for the map (bounding box / text filters).",
    query: ["q", "city", "postalCode", "minLat", "maxLat", "minLng", "maxLng"], curated: [] },
  { method: "GET", path: "/api/public/clubs/stats", tier: "public", group: "public", response: "json",
    description: "Club directory statistics.", curated: [] },
  { method: "GET", path: "/api/public/clubs/talent-pipeline.json", tier: "public", group: "public", response: "json",
    description: "Clubs ranked by youth talent pipeline.", query: ["q", "lv", "bezirk", "state", "sort", "page"],
    curated: ["get_ranking_dataset"] },

  // ── Public: legacy DWZ archive ───────────────────────────────────────
  { method: "GET", path: "/api/public/dwz-archive/players/{pkz}", tier: "public", group: "public", response: "json",
    description: "Legacy DWZ archive: one player's historical record.", curated: ["get_legacy_player"] },
  { method: "GET", path: "/api/public/dwz-archive/tournaments", tier: "public", group: "public", response: "json",
    description: "Legacy DWZ archive: tournament search.", query: ["q", "vkz", "year", "page", "pageSize"], curated: [] },
  { method: "GET", path: "/api/public/dwz-archive/tournaments/{id}", tier: "public", group: "public", response: "json",
    description: "Legacy DWZ archive: one tournament (games=1 includes the games).", query: ["games"], curated: [] },
];

function withDestructive(spec: ApiRouteSpec): ApiRouteEntry {
  return Object.freeze({
    ...spec,
    destructive: isDestructiveApiRoute(spec.method, samplePathFor(spec.path)),
  });
}

export const API_CATALOG: readonly ApiRouteEntry[] = Object.freeze(SPECS.map(withDestructive));

// ─── Exclusions (B5) ─────────────────────────────────────────────────────

export const EXCLUDED_ROUTES: readonly ExcludedRoute[] = Object.freeze([
  // Credential / session bootstrap.
  { path: "/api/auth/{...nextauth}", reason: "auth-bootstrap" },
  { path: "/api/auth/register", reason: "auth-bootstrap" },
  { path: "/api/auth/forgot-password", reason: "auth-bootstrap" },
  { path: "/api/auth/reset-password", reason: "auth-bootstrap" },
  { path: "/api/auth/email-link/request", reason: "auth-bootstrap" },
  { path: "/api/auth/email-link/verify", reason: "auth-bootstrap" },
  // Team leagues, Phase 5: accepting an invitation creates or links an account.
  { method: "POST", path: "/api/league/invites/accept", reason: "auth-bootstrap" },
  // Club rating: links the signed-in account to a club member.
  { method: "POST", path: "/api/league/clubs/join", reason: "auth-bootstrap" },
  { method: "POST", path: "/api/account/change-password", reason: "auth-bootstrap" },
  { method: "POST", path: "/api/account/players/{profileKey}/split", reason: "auth-bootstrap" },
  { method: "POST", path: "/api/me/tokens", reason: "auth-bootstrap" },
  // Impersonation.
  { method: "POST", path: "/api/auth/end-impersonation", reason: "impersonation" },
  { method: "POST", path: "/api/admin/users/{id}/impersonate", reason: "impersonation" },
  // Server-to-server / self.
  { path: "/api/internal/backup-status", reason: "internal" },
  { path: "/api/internal/fide-import", reason: "internal" },
  // The proxy's rewrite target of a feature switched off in the offline
  // profile (src/lib/offline/unavailable-routes.ts); 404 outside it.
  { path: "/api/offline/unavailable", reason: "internal" },
  // The demo data of the offline binary (load / remove from the tournaments
  // page; docs/plans/offline-single-binary.md, Phase 2c); 404 outside it.
  { path: "/api/offline/demo-data", reason: "offline-page" },
  // The offline sync of a single tournament (docs/plans/offline-single-binary.md,
  // Phase 3a): checkout / release, push, check-in, status; 404 unless the
  // runtime setting offline.syncEnabled is on.
  { path: `${T}/offline/checkout`, reason: "offline-sync" },
  { method: "POST", path: `${T}/offline/push`, reason: "offline-sync" },
  { method: "POST", path: `${T}/offline/checkin`, reason: "offline-sync" },
  { method: "GET", path: `${T}/offline/status`, reason: "offline-sync" },
  // Phase 3b: the holder's re-download (crash resume), whole events, the
  // upload of a tournament started offline, the server card of the binary's
  // connection, and the rating lists for the binary — all 404 unless
  // offline.syncEnabled is on.
  { method: "GET", path: `${T}/offline/payload`, reason: "offline-sync" },
  { path: "/api/events/{id}/offline/checkout", reason: "offline-sync" },
  { method: "POST", path: "/api/events/{id}/offline/push", reason: "offline-sync" },
  { method: "POST", path: "/api/events/{id}/offline/checkin", reason: "offline-sync" },
  { method: "GET", path: "/api/events/{id}/offline/status", reason: "offline-sync" },
  { method: "GET", path: "/api/events/{id}/offline/payload", reason: "offline-sync" },
  { method: "POST", path: "/api/offline/tournaments", reason: "offline-sync" },
  { method: "GET", path: "/api/offline/server", reason: "offline-sync" },
  { method: "GET", path: "/api/offline/rating-lists", reason: "offline-sync" },
  { method: "GET", path: "/api/offline/rating-lists/{id}/download", reason: "offline-sync" },
  // The offline app's statistics (Phase 3c): the binary's daily hello (public,
  // 404 in the offline profile), the admin CSV, the binary's own switch.
  { method: "POST", path: "/api/offline/hello", reason: "offline-stats" },
  { method: "GET", path: "/api/offline/stats/daily.csv", reason: "offline-stats" },
  { method: "GET", path: "/api/offline/stats/activity.csv", reason: "offline-stats" },
  { path: "/api/offline/local/hello", reason: "offline-page" },
  // The binary's own Offline & Sync page (connection, sync actions, rating
  // lists on this computer); 404 outside the offline profile.
  { path: "/api/offline/local/connection", reason: "offline-page" },
  { path: "/api/offline/local/remote", reason: "offline-page" },
  { path: "/api/offline/local/sync", reason: "offline-page" },
  { path: "/api/offline/local/rating-lists", reason: "offline-page" },
  // Phase 4: "allow other devices on this network" (the binary's own switches).
  { path: "/api/offline/local/lan", reason: "offline-page" },
  // Phase 5: local backups (restore at the next start) and "export everything".
  { path: "/api/offline/local/backups", reason: "offline-page" },
  { path: "/api/offline/local/export-everything", reason: "offline-page" },
  // Phase 5 C: the explained refusal of a write while the disk is almost full (the proxy's rewrite target).
  { path: "/api/offline/disk-full", reason: "internal" },
  { path: "/api/mcp", reason: "self" },
  { method: "GET", path: "/api/health", reason: "self" },
  // Broadcast relay ingest (own token).
  { method: "POST", path: `${T}/broadcast/ingest`, reason: "ingest-token" },
  // Browser assets, feeds and redirects.
  { method: "GET", path: "/api/public/tournaments.ics", reason: "browser-asset" },
  { method: "GET", path: "/api/public/tournaments.rss", reason: "browser-asset" },
  { method: "GET", path: "/api/public/arbiters/{slugOrId}/tournaments.ics", reason: "browser-asset" },
  { method: "GET", path: "/api/public/arbiters/{slugOrId}/tournaments.rss", reason: "browser-asset" },
  { method: "GET", path: `${P}/ical`, reason: "browser-asset" },
  { method: "GET", path: `${P}/teams/{teamId}/ical`, reason: "browser-asset" },
  { method: "GET", path: "/api/public/events/{slug}/clubs/{clubId}/ical", reason: "browser-asset" },
  { method: "GET", path: `${P}/check-in/qr`, reason: "browser-asset" },
  { method: "GET", path: `${P}/check-in/qr-scan`, reason: "browser-asset" },
  { method: "GET", path: `${P}/players/{playerId}/report.pdf`, reason: "browser-asset" },
  { method: "GET", path: `${PL}/{slugOrId}/badge.svg`, reason: "browser-asset" },
  { method: "GET", path: `${PL}/{slugOrId}/games.pgn`, reason: "browser-asset" },
  { method: "GET", path: `${T}/images/{imageId}/file`, reason: "browser-asset" },
  { method: "GET", path: "/api/admin/jobs/{id}/stream", reason: "sse" },
  { method: "GET", path: `${T}/online/stream`, reason: "sse" },
  { method: "GET", path: `${P}/online/games/{gameId}/stream`, reason: "sse" },
  // Portal-cookie / e-mail-token player self-service.
  { method: "GET", path: `${T}/player-reports/stream`, reason: "sse" },
  { path: `${P}/my-round`, reason: "portal-cookie" },
  { path: `${P}/score-sheets`, reason: "portal-cookie" },
  { path: `${P}/score-sheets/{gameId}`, reason: "portal-cookie" },
  { path: `${P}/score-sheets/{gameId}/photos`, reason: "portal-cookie" },
  { path: `${P}/score-sheets/{gameId}/read`, reason: "portal-cookie" },
  { path: `${P}/score-sheets/photos/{photoId}`, reason: "portal-cookie" },
  { path: `${P}/survey`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/withdraw`, reason: "portal-cookie" },
  { path: `${P}/byes`, reason: "portal-cookie" },
  { path: `${P}/armageddon`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/check-in`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/results`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/results/confirm`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/results/dispute`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/disputes`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/kiosk/submit-result`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/accept-rules`, reason: "portal-cookie" },
  // Online play: the visitor's seat comes from the portal cookie (or the session).
  { method: "GET", path: `${P}/online/mine`, reason: "portal-cookie" },
  { method: "GET", path: `${P}/online/games/{gameId}`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/online/games/{gameId}/move`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/online/games/{gameId}/action`, reason: "portal-cookie" },
  { path: `${P}/online/games/{gameId}/chat`, reason: "portal-cookie" },
  { method: "GET", path: `${P}/online/games/{gameId}/pgn`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/magic-link`, reason: "portal-cookie" },
  { method: "GET", path: `${P}/portal`, reason: "portal-cookie" },
  { method: "GET", path: `${P}/portal/verify`, reason: "portal-cookie" },
  // Finding 85: the walk-in link's token exchange (a browser navigation; sets the portal cookie).
  { method: "GET", path: `${P}/portal/walk-in`, reason: "portal-cookie" },
  // Phase 4: portal sign-in with an access slip (sets the slip cookie).
  { path: `${P}/portal/slip`, reason: "portal-cookie" },
  { method: "PATCH", path: `${P}/highlights/{highlightId}`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/images`, reason: "portal-cookie" },
  { method: "POST", path: `${P}/register`, reason: "portal-cookie" },
  { method: "GET", path: `${P}/registrations/mine`, reason: "portal-cookie" },
  { method: "GET", path: `${P}/receipts/{receiptId}`, reason: "portal-cookie" },
  { method: "PATCH", path: `${P}/registrations/{registrationId}`, reason: "portal-cookie" },
  { path: `${P}/register-team`, reason: "portal-cookie" },
  { method: "POST", path: "/api/public/profile/claim", reason: "portal-cookie" },
  { path: "/api/public/profile/{key}/erase", reason: "portal-cookie" },
  { method: "GET", path: "/api/public/profile/{key}/export", reason: "portal-cookie" },
  { method: "PUT", path: "/api/public/email-preferences", reason: "portal-cookie" },
  // Anonymous web push follows of one device (docs/plans/web-push-notifications.md §4).
  { method: "PUT", path: `${P}/push/follows`, reason: "push-device" },
  { method: "POST", path: `${P}/push/follows/query`, reason: "push-device" },
  // Duplicated by run_admin_job.
  { method: "POST", path: "/api/rating-lists/dwz-sync", reason: "duplicate" },
  { method: "POST", path: "/api/rating-lists/fide-sync", reason: "duplicate" },
] satisfies ExcludedRoute[]);

// ─── Lookup ──────────────────────────────────────────────────────────────

interface CompiledTemplate {
  path: string;
  segments: TemplateSegment[];
}

let compiled: CompiledTemplate[] | null = null;

/** Every distinct path template (catalogue + exclusions), parsed once. */
function templates(): CompiledTemplate[] {
  if (compiled) return compiled;
  const paths = new Set<string>();
  for (const e of API_CATALOG) paths.add(e.path);
  for (const e of EXCLUDED_ROUTES) paths.add(e.path);
  compiled = [...paths].flatMap((path) => {
    const segments = parseTemplate(path);
    return segments ? [{ path, segments }] : [];
  });
  return compiled;
}

/** Most specific template matching a concrete path (App Router precedence: static > dynamic > catch-all). */
export function matchTemplate(concretePath: string): { path: string; params: Record<string, string> } | undefined {
  const segs = concreteSegments(concretePath);
  if (!segs) return undefined;
  let best: { tpl: CompiledTemplate; rank: number[] } | undefined;
  for (const tpl of templates()) {
    const rank = matchRank(tpl.segments, segs);
    if (!rank) continue;
    if (!best || compareRank(rank, best.rank) > 0) best = { tpl, rank };
  }
  if (!best) return undefined;
  const params: Record<string, string> = {};
  best.tpl.segments.forEach((t, i) => {
    if (t.kind === "param") params[t.name] = segs[i];
    else if (t.kind === "catchAll") params[t.name] = segs.slice(i).join("/");
  });
  return { path: best.tpl.path, params };
}

export type ResolvedApiRoute =
  | { kind: "catalog"; entry: ApiRouteEntry; params: Record<string, string> }
  | { kind: "excluded"; exclusion: ExcludedRoute }
  | { kind: "method_not_allowed"; path: string; allowed: HttpMethod[] }
  | { kind: "unknown" };

/**
 * Resolve a (method, concrete path) the way the App Router would: pick the
 * route FILE first (most specific template), then the method on it.
 */
export function resolveApiRoute(method: string, concretePath: string): ResolvedApiRoute {
  const m = method.toUpperCase();
  const match = matchTemplate(concretePath);
  if (!match) return { kind: "unknown" };
  const exclusion = EXCLUDED_ROUTES.find((e) => e.path === match.path && (!e.method || e.method === m));
  if (exclusion) return { kind: "excluded", exclusion };
  const entry = API_CATALOG.find((e) => e.path === match.path && e.method === m);
  if (entry) return { kind: "catalog", entry, params: match.params };
  const allowed = API_CATALOG.filter((e) => e.path === match.path).map((e) => e.method);
  return allowed.length > 0 ? { kind: "method_not_allowed", path: match.path, allowed } : { kind: "unknown" };
}

/** Catalogue entry for a (method, concrete path), or undefined when unknown, excluded or wrong method. */
export function findRoute(method: string, concretePath: string): ApiRouteEntry | undefined {
  const r = resolveApiRoute(method, concretePath);
  return r.kind === "catalog" ? r.entry : undefined;
}

/** Exclusion that covers a (method, concrete path), if any. */
export function findExcludedRoute(method: string, concretePath: string): ExcludedRoute | undefined {
  const r = resolveApiRoute(method, concretePath);
  return r.kind === "excluded" ? r.exclusion : undefined;
}

// ─── Schema summaries + listing ──────────────────────────────────────────

export type JsonSchema = Record<string, unknown>;

/** JSON Schema of the route's body (input side), "multipart", or null (no body / not convertible). */
export function summarizeBody(entry: Pick<ApiRouteSpec, "body">): JsonSchema | "multipart" | null {
  const body = entry.body;
  if (body === undefined || body === "none") return null;
  if (body === "multipart") return "multipart";
  try {
    return z.toJSONSchema(body, { io: "input", unrepresentable: "any" }) as JsonSchema;
  } catch {
    return null;
  }
}

export interface CatalogListOptions {
  group?: ToolGroup;
  method?: string;
  search?: string;
  includeSchemas?: boolean;
}

export interface CatalogListItem {
  method: HttpMethod;
  path: string;
  tier: ApiTier;
  destructive: boolean;
  group: ToolGroup;
  description: string;
  response: ApiResponseKind;
  body: "json" | "multipart" | "none";
  bodyHint?: string;
  query?: string[];
  curated?: string[];
  schema?: JsonSchema | "multipart" | null;
}

function bodyKind(entry: ApiRouteEntry): CatalogListItem["body"] {
  if (entry.body === "multipart") return "multipart";
  if (entry.body === undefined || entry.body === "none") return entry.bodyHint ? "json" : "none";
  return "json";
}

/** Compact, filterable view of the catalogue (what `list_api_routes` returns). */
export function listCatalog(opts: CatalogListOptions = {}): CatalogListItem[] {
  const method = opts.method?.toUpperCase();
  const needle = opts.search?.trim().toLowerCase();
  return API_CATALOG.filter((e) => {
    if (opts.group && e.group !== opts.group) return false;
    if (method && e.method !== method) return false;
    if (needle) {
      const hay = [e.path, e.description, e.bodyHint ?? "", ...(e.curated ?? [])].join(" ").toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  }).map((e) => {
    const item: CatalogListItem = {
      method: e.method,
      path: e.path,
      tier: e.tier,
      destructive: e.destructive,
      group: e.group,
      description: e.description,
      response: e.response,
      body: bodyKind(e),
    };
    if (e.bodyHint) item.bodyHint = e.bodyHint;
    if (e.query && e.query.length > 0) item.query = e.query;
    if (e.curated && e.curated.length > 0) item.curated = e.curated;
    if (opts.includeSchemas) item.schema = summarizeBody(e);
    return item;
  });
}

/** Normalise a caller-supplied path for classification (re-exported for call_api). */
export function normalizeCatalogPath(path: string): string {
  return normalizeApiPath(path);
}
