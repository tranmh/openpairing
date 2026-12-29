/**
 * The shared steps of the lineup routes (docs/plans/team-leagues.md,
 * Phase 4): the division as they read it (404, 400 for an individual type or
 * a team division not in league mode), the refusal with params, and the
 * JSON of a match's lineups — what the lineup dialog shows: each side's
 * squad (with appearance counts), the team's players outside the squad,
 * the stored lineup, and the rule violations of what is stored (the
 * cross-team rules live on the server; the binary checks its own division
 * only and says so: `crossTeamScope: "division"`).
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { blocked, exit } from "@/lib/api/route";
import type { BlockInstance } from "@/lib/blocks/response";
import { effectiveDefinition } from "@/lib/blocks/definitions";
import { lockRound } from "@/lib/rounds/lock";
import { answerBlocks, leagueNotFound } from "./match-facts-route";
import { isTeamSystem } from "@/lib/tournament-types";
import { lineupBlocks, lockedBoard, personNames, resolveSubmittedSeats, squadEntryOfPlayer, writeLineup } from "./lineup-apply";
import type { SquadListEntry } from "./lineup-entries";
import {
  crossTeamMatchOf,
  crossTeamScope,
  isLineupDivision,
  LINEUP_DIVISION_SELECT,
  loadCrossTeamFacts,
  loadMatchCrossTeamFacts,
  loadMatchLineupContext,
  loadSeasonAppearances,
  matchLineupInput,
  NO_APPEARANCES,
  type LineupDivision,
  type MatchLineupContext,
} from "./lineup-load";
import { captainMayChangeLineup } from "./match-report";
import { findingsOfViolations, type LineupFinding } from "./lineup-findings";
import { struckMatchRefusal } from "./struck-matches";
import { sendLineupFindingsMail } from "./league-mail";
import {
  CROSS_TEAM_RULES,
  LINEUP_RULES,
  LINEUP_RULE_BLOCKS,
  RESULT_RULES,
  checkLineupSide,
  checkMatchLineups,
  lineupRuleOfBlock,
  ruleApplies,
  type LineupSideKey,
} from "./lineup-rules";

/** The division of a lineup route, or the route's 404 / 400. */
export async function requireLineupDivision(id: string, client: Pick<typeof db, "tournament"> = db): Promise<LineupDivision> {
  const t = await client.tournament.findUnique({ where: { id }, select: LINEUP_DIVISION_SELECT });
  const tL = await getTranslations("leagueApi");
  if (!t) exit(NextResponse.json({ error: tL("tournamentNotFound") }, { status: 404 }));
  if (!isTeamSystem(t!.type)) exit(NextResponse.json({ error: tL("notATeamTournament") }, { status: 400 }));
  if (!isLineupDivision(t!)) exit(NextResponse.json({ error: tL("lineupNotLeagueDivision") }, { status: 400 }));
  return t!;
}

/** A 400 with a `leagueApi` message and its params. */
export async function lineupRefusal(key: string, params: Record<string, string | number> = {}, status = 400): Promise<never> {
  const tL = await getTranslations("leagueApi");
  return exit(NextResponse.json({ error: tL(key, params), code: key }, { status }));
}

/** The side of a route segment (`home` / `away`), or null. */
export function sideParam(v: string): LineupSideKey | null {
  return v === "home" || v === "away" ? v : null;
}

/**
 * A team's players (members of the team), for the resolver: with the
 * identity keys a player is matched to a squad entry by (`squadEntryOfPlayer`).
 * Server-side only — the dialog's JSON leaves the identity keys out
 * (`matchLineupsJson`).
 */
export async function loadTeamPlayers(client: Pick<Prisma.TransactionClient, "player">, tournamentId: string, teamId: string) {
  const rows = await client.player.findMany({
    where: { tournamentId, teamMember: { teamId } },
    select: {
      id: true,
      name: true,
      squadEntryId: true,
      active: true,
      ratingNational: true,
      fideId: true,
      nationalId: true,
      pkz: true,
      dwzIndex: true,
      birthDate: true,
      email: true,
      userId: true,
      teamMember: { select: { teamId: true, boardNumber: true } },
    },
    orderBy: { teamMember: { boardNumber: "asc" } },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    squadEntryId: r.squadEntryId,
    active: r.active,
    ratingNational: r.ratingNational,
    fideId: r.fideId,
    nationalId: r.nationalId,
    pkz: r.pkz,
    dwzIndex: r.dwzIndex,
    birthDate: r.birthDate,
    email: r.email,
    userId: r.userId,
    teamId: r.teamMember?.teamId ?? null,
    boardNumber: r.teamMember?.boardNumber ?? 0,
  }));
}

/**
 * A squad entry as the lineup dialog receives it (review finding M2): what
 * the dialog shows and the browser's rules read — never the contact data or
 * the identity keys (e-mail, birth date, FIDE id, national id, member key),
 * which stay with the squad editor of the season's owner and the admin tier.
 */
export function lineupSquadEntryJson(e: SquadListEntry) {
  return {
    id: e.id,
    rank: e.rank,
    name: e.name,
    teamNumber: e.teamNumber,
    reserveTeamNumber: e.reserveTeamNumber,
    reserveRank: e.reserveRank,
    isGuest: e.isGuest,
    status: e.status,
    validFrom: e.validFrom,
    validUntil: e.validUntil,
    ratingNational: e.ratingNational,
    ratingInternational: e.ratingInternational,
    title: e.title,
  };
}

/** The lineups of a match as the GET answers them (a read transaction); null when there is no such match. */
export async function readMatchLineups(division: LineupDivision, matchId: string) {
  return db.$transaction(async (tx) => {
    const ctx = await loadMatchLineupContext(tx, division, matchId);
    return ctx ? matchLineupsJson(tx, ctx) : null;
  });
}

/** The JSON of a match's lineups (see the file comment). */
export async function matchLineupsJson(client: Prisma.TransactionClient, ctx: MatchLineupContext) {
  const input = matchLineupInput(ctx);
  const scope = await crossTeamScope(client, ctx.division, ctx.season);
  const persons = [...(input.home?.seats ?? []), ...(input.away?.seats ?? [])].map((s) => s.person);
  const cross = await loadCrossTeamFacts(client, { ...scope, ...crossTeamMatchOf(ctx), persons });
  const violations = checkMatchLineups(input, ctx.settings, cross);
  const entryIds = [...(ctx.squads.home.entries ?? []), ...(ctx.squads.away?.entries ?? [])].map((e) => e.id);
  const appearances = await loadSeasonAppearances(client, scope, entryIds);
  const side = async (key: LineupSideKey) => {
    const team = key === "home" ? ctx.match.homeTeam : ctx.match.awayTeam;
    if (!team) return null;
    const squad = ctx.squads[key]!;
    const lineup = ctx.lineups[key];
    // The team's players outside the squad list: neither materialised from an
    // entry nor the same person as one (that one is picked as the entry).
    const outside = (await loadTeamPlayers(client, ctx.division.id, team.id)).filter((p) => !squadEntryOfPlayer(p, squad.entries));
    return {
      team: { id: team.id, name: team.name, clubTeamNumber: team.clubTeamNumber, leagueClubId: team.leagueClubId, active: team.active },
      squadSource: squad.source,
      squad: squad.entries.map((e) => ({ ...lineupSquadEntryJson(e), appearances: appearances.get(e.id) ?? NO_APPEARANCES })),
      players: outside.map((p) => ({ id: p.id, name: p.name, squadEntryId: p.squadEntryId, active: p.active, ratingNational: p.ratingNational, teamId: p.teamId, boardNumber: p.boardNumber })),
      lineup,
      violations: violations.filter((v) => v.side === key),
    };
  };
  return {
    matchId: ctx.match.id,
    roundNumber: ctx.match.round.roundNumber,
    roundStatus: ctx.match.round.status,
    matchDate: ctx.matchDate?.toISOString() ?? null,
    boardCount: ctx.division.boardCount,
    bye: ctx.match.awayTeamId === null,
    tiebreakRound: ctx.match.round.koTiebreakStage !== null,
    lockedBoard: lockedBoard(ctx),
    boardsBuilt: ctx.match.boardPairings.length > 0,
    crossTeamScope: scope.scope,
    rules: LINEUP_RULES.filter((r) => ruleApplies(ctx.settings, r)),
    crossTeamRules: [...CROSS_TEAM_RULES],
    settings: {
      minPlayers: ctx.settings.minPlayers,
      forfeitCap: ctx.settings.forfeitCap,
      guestQuota: ctx.settings.guestQuota,
      lockInAppearances: ctx.settings.lockInAppearances,
      violations: ctx.settings.violations,
      weekendIsOneDay: ctx.settings.weekendIsOneDay,
    },
    home: await side("home"),
    away: await side("away"),
    matchViolations: violations.filter((v) => v.side === null),
  };
}

export type MatchLineupsJson = Awaited<ReturnType<typeof matchLineupsJson>>;

/**
 * Who submits a lineup (Phase 5): the director (`requireTournamentAccess`),
 * who may accept the lineup rules' class-i blocks with `acks` (the accepted
 * ones are kept as accepted findings, `MatchLineup.findings`), or a team
 * official of the side (`requireTeamOfficialAccess`), who accepts none.
 *
 * A captain's lineup that breaks a class-i rule follows the division's
 * violation mode (league WTO port, phase 4; `leagueLineupRules.violations`):
 * - `WARN` (the WTO default — SVW WTO § 15 (3) / (4): a wrong lineup is
 *   played and corrected by the director afterwards): accepted as a clean
 *   one (boards built, players materialised); each breach is stored as an
 *   open finding and the director is mailed (`afterLineupSubmitted`);
 * - `HOLD`: stored with the blocks open (`MatchLineup.openBlocks`), no boards
 *   until the director submits it accepting them.
 * Impossible lineups are refused in both modes: a class-ii block (a player on
 * two boards, a player of another team of the division) and a player on no
 * list of the club (`notInSquad`, IMPOSSIBLE_FOR_CAPTAIN: 409
 * `lineupNotOnClubList`), besides the plain refusals of the resolver (a
 * withdrawn player, a player of another team, a squad entry of another club).
 */
export type LineupSubmitter = { kind: "director"; acks: ReadonlySet<string> } | { kind: "teamOfficial" };

/**
 * The transaction body of a lineup submission, shared by the director's
 * lineup PUT and the captain's: the round lock, the checks of the match and
 * team, the lineup rules, the write (`writeLineup`). Refusals exit (rolling
 * the transaction back). Returns what the route audits.
 */
export async function submitLineupTx(
  tx: Prisma.TransactionClient,
  input: {
    tournamentId: string;
    division: LineupDivision;
    matchId: string;
    roundId: string;
    side: LineupSideKey;
    entries: Parameters<typeof resolveSubmittedSeats>[2];
    submitter: LineupSubmitter;
    submittedById: string | null;
    now: Date;
  },
) {
  const { tournamentId: id, division, matchId, side } = input;
  const status = await lockRound(tx, input.roundId);
  if (status === null) return leagueNotFound("matchNotFound");
  const ctx = await loadMatchLineupContext(tx, division, matchId);
  if (!ctx) return leagueNotFound("matchNotFound");
  if (ctx.match.awayTeamId === null) return lineupRefusal("lineupMatchIsBye");
  if (status === "COMPLETED") return lineupRefusal("lineupRoundCompleted", { round: ctx.match.round.roundNumber });
  // A knockout tiebreak sub-round is seated from its head match's two
  // lineups (review finding m3): it has no lineups of its own.
  if (ctx.match.round.koTiebreakStage !== null) return lineupRefusal("lineupTiebreakRound");
  const team = side === "home" ? ctx.match.homeTeam : ctx.match.awayTeam!;
  // A withdrawn team fields nobody (review finding m4): reinstate it first.
  if (!team.active) return lineupRefusal("lineupTeamWithdrawn", { team: team.name });
  // League WTO port, phase 5 (SVW WTO § 8 (2)): the match of a struck team is
  // never played — the other side fields nobody either (class ii).
  const struck = await struckMatchRefusal(tx, id, ctx.match);
  if (struck) blocked(struck, id);
  // Phase 5 review M4: once both lineups are in, a team official no longer
  // changes the own one (either side may have seen the other's); the
  // director does (409, the director's lineup dialog).
  if (
    input.submitter.kind === "teamOfficial" &&
    !captainMayChangeLineup({ ownSubmitted: ctx.lineups[side] !== null, opponentSubmitted: ctx.lineups[side === "home" ? "away" : "home"] !== null })
  ) {
    return lineupRefusal("lineupLockedForCaptain", { team: team.name }, 409);
  }
  const locked = lockedBoard(ctx);
  if (locked !== null) {
    blocked(
      {
        code: "LINEUP_AFTER_RESULT",
        error: { ns: "tournamentApi", key: "cannotChangeLineupAfterResult" },
        params: { board: locked },
        workaroundParams: { enterResults: { roundNumber: ctx.match.round.roundNumber } },
      },
      id,
    );
  }
  const players = await loadTeamPlayers(tx, id, team.id);
  const resolved = resolveSubmittedSeats(ctx, side, input.entries, players);
  if (!resolved.ok) return lineupRefusal(resolved.error.key, resolved.error.params);

  const lineupInput = matchLineupInput(ctx, { side, entries: resolved.entries });
  const cross = await loadMatchCrossTeamFacts(tx, ctx, lineupInput);
  const violations = checkLineupSide(lineupInput[side]!, lineupInput, ctx.settings, cross);
  const names = personNames(resolved.entries);
  const blocks = lineupBlocks(violations, { teamName: team.name, names });
  let accepted: BlockInstance[] = [];
  let openBlocks: string[] = [];
  let findings: LineupFinding[] = [];
  /** A captain's breaches, for the director's mail (stored only under WARN). */
  let captainFindings: LineupFinding[] = [];
  const findingsOf = (acceptedBy: { byId: string | null } | null) =>
    findingsOfViolations(
      violations.filter((v) => !RESULT_RULES.has(v.rule)),
      { side, stage: "lineup", names, now: input.now, accepted: acceptedBy },
    );
  if (input.submitter.kind === "director") {
    accepted = answerBlocks(blocks, input.submitter.acks, id);
    // The blocks the director accepted are kept as accepted findings.
    findings = findingsOf({ byId: input.submittedById });
  } else {
    // A captain accepts nothing: a class-ii block refuses, and so does a
    // player on no list of the club (an impossible lineup, both modes).
    const classII = blocks.find((b) => !effectiveDefinition(b).overridable);
    if (classII) blocked(classII, id);
    const impossible = blocks.find((b) => IMPOSSIBLE_FOR_CAPTAIN.has(b.code));
    if (impossible) {
      return lineupRefusal("lineupNotOnClubList", { team: team.name, boards: String(impossible.params?.boards ?? "–"), players: String(impossible.params?.players ?? "–") }, 409);
    }
    captainFindings = findingsOf(null);
    if (ctx.settings.violations === "WARN") {
      // SVW WTO § 15 (3) / (4): played, corrected by the director afterwards.
      findings = captainFindings;
    } else {
      openBlocks = blocks.map((b) => b.code);
    }
  }
  const acceptedRules = accepted.map((b) => lineupRuleOfBlock(b.code)).filter((r): r is NonNullable<typeof r> => r !== null);

  const written = await writeLineup(tx, {
    ctx,
    side,
    entries: resolved.entries,
    acceptedRules,
    openBlocks,
    findings,
    submittedById: input.submittedById,
    now: input.now,
  });
  if (!written.ok) {
    if ("block" in written) return blocked(written.block, id);
    return lineupRefusal(written.error.key, written.error.params);
  }
  return { ctx, team, accepted, openBlocks, findings, captainFindings, written };
}

/**
 * After a captain's lineup committed (fire-and-forget): the division's
 * directors are mailed its breaches — stored as findings (WARN) or held as
 * open blocks (HOLD). No mail for a clean lineup.
 */
export function afterCaptainLineup(
  division: Pick<LineupDivision, "id" | "name">,
  submitted: { ctx: MatchLineupContext; team: { name: string }; captainFindings: readonly LineupFinding[]; openBlocks: readonly string[] },
  locale: string,
): void {
  if (submitted.captainFindings.length === 0) return;
  const { ctx } = submitted;
  void sendLineupFindingsMail({
    tournamentId: division.id,
    divisionName: division.name,
    matchId: ctx.match.id,
    roundNumber: ctx.match.round.roundNumber,
    match: `${ctx.match.homeTeam.name} – ${ctx.match.awayTeam?.name ?? ""}`,
    team: submitted.team.name,
    findings: submitted.captainFindings,
    held: submitted.openBlocks.length > 0,
    locale,
  });
}

/**
 * The lineup blocks a captain's lineup is refused on in both violation modes
 * (league WTO port, phase 4: "only impossible lineups stay refusals"): a
 * player on no list of the club. The class-ii blocks (a player twice, a
 * player of another team) refuse anyway.
 */
export const IMPOSSIBLE_FOR_CAPTAIN: ReadonlySet<string> = new Set([LINEUP_RULE_BLOCKS.notInSquad]);
