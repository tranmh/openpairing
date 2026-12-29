/**
 * The server's re-check of lineups that came with an offline push
 * (docs/plans/team-leagues.md, Phase 4, "Offline binary"; review finding m8).
 * The binary checks a lineup against its own division and the squad snapshot
 * of the checkout; here, after the push committed, the server checks again
 * with the live squad lists and the season's other divisions — every rule,
 * the single-team ones included (an entry rejected, re-ranked or deregistered
 * online while the division was out shows up here). A violation the lineup
 * did not accept is reported to the director as an explained notice (the push
 * answer's `lineupNotices`, and every later lineup read online shows it); the
 * push is never refused.
 *
 * Bounded and once: only the matches whose lineups this push brought new or
 * changed, plus those naming a squad entry changed online since the previous
 * push (or the checkout) — so a notice is reported by the push that caused
 * it, not by every later push. The season's rows the cross-team rules read
 * are loaded once for all those matches (`loadCrossTeamRows`), not per match.
 * Not seen: a squad entry deleted online (it leaves no row to compare).
 *
 * League WTO port, phase 4: under the violation mode WARN the re-check also
 * stores what it found as the lineups' findings (stage `lineup`, a rule the
 * lineup accepted marked accepted; `writePushedFindings`) and judges the
 * results the push brought (`recordReportFindings`, stage `report`, without
 * writing the § 15 (3) sanction: the arbiter who entered them offline is the
 * director — the finding tells him). Each match under its round lock, in its
 * own short transaction after the push; an error costs the findings, never
 * the push. A match whose result the push changed or approved while its
 * lineups came back unchanged (`resultMatchIds`, push-apply.ts
 * `changedResultMatchIds`), and in HOLD a match with a changed lineup, gets
 * the report stage alone (`judgePushedReport`), in every violation mode — as
 * a result entered online does.
 */
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { lockRound } from "@/lib/rounds/lock";
import { personNames } from "./lineup-apply";
import { findingsOfViolations, findingsValue, replaceStageFindings, sameFindings } from "./lineup-findings";
import { recordReportFindings } from "./report-findings";
import { readLineupEntries } from "./lineup-entries";
import {
  LINEUP_DIVISION_SELECT,
  crossTeamFactsOf,
  crossTeamMatchOf,
  crossTeamScope,
  isLineupDivision,
  loadCrossTeamRows,
  loadMatchLineupContext,
  matchLineupInput,
  type MatchLineupContext,
} from "./lineup-load";
import { LINEUP_RULE_BLOCKS, RESULT_RULES, checkMatchLineups, isAccepted, type LineupViolation } from "./lineup-rules";
import { liveSeasonOf } from "./squad-store";

/** One violation of a pushed lineup (an explained notice; never a refusal). */
export interface LineupNotice {
  code: string;
  matchId: string;
  roundNumber: number;
  side: "home" | "away";
  team: string;
  boards: number[];
  players: string[];
}

/**
 * The notices of a match's violations the lineups did not accept: one per
 * match, side and rule (boards and players merged). Pure.
 */
export function lineupNoticesOf(ctx: MatchLineupContext, violations: readonly LineupViolation[]): LineupNotice[] {
  const notices: LineupNotice[] = [];
  for (const v of violations) {
    const side = v.side;
    if (side === null) continue;
    if (isAccepted(v, ctx.lineups[side]?.acceptedRules ?? [])) continue;
    const team = side === "home" ? ctx.match.homeTeam : ctx.match.awayTeam;
    const boards = v.boards ?? (v.board === null ? [] : [v.board]);
    const names = boards
      .map((b) => ctx.lineups[side]?.entries.find((e) => e.board === b)?.name)
      .filter((n): n is string => typeof n === "string");
    const code = LINEUP_RULE_BLOCKS[v.rule];
    const existing = notices.find((n) => n.side === side && n.code === code);
    if (existing) {
      existing.boards.push(...boards.filter((b) => !existing.boards.includes(b)));
      existing.players.push(...names.filter((n) => !existing.players.includes(n)));
      continue;
    }
    notices.push({
      code,
      matchId: ctx.match.id,
      roundNumber: ctx.match.round.roundNumber,
      side,
      team: team?.name ?? "",
      boards: [...boards],
      players: [...new Set(names)],
    });
  }
  return notices;
}

/**
 * The notices of a push (see the file comment): the matches `matchIds`
 * (lineups the push brought new or changed) and those whose lineups name a
 * squad entry changed online since `since`. Empty for a division not in
 * league mode.
 */
export async function recheckPushedLineups(
  client: PrismaClient,
  tournamentId: string,
  recheck: { matchIds: readonly string[]; since: Date | null; resultMatchIds?: readonly string[] },
): Promise<LineupNotice[]> {
  const division = await client.tournament.findUnique({ where: { id: tournamentId }, select: LINEUP_DIVISION_SELECT });
  if (!division || !isLineupDivision(division)) return [];
  const result = await recheckLineups(client, division, recheck);
  // League WTO port, phase 4: the results the push changed or approved are
  // judged as a result entered online is (`recordReportFindings`, every
  // violation mode), also where the lineups came back unchanged. A match
  // whose findings `writePushedFindings` wrote (WARN) was judged there.
  const judged = new Set(result.judged);
  for (const matchId of new Set([...(recheck.resultMatchIds ?? []), ...result.rechecked])) {
    if (judged.has(matchId)) continue;
    try {
      await judgePushedReport(client, tournamentId, matchId, new Date());
    } catch (err) {
      console.error("[lineup-recheck] report findings not written for match", matchId, err);
    }
  }
  return result.notices;
}

/**
 * A pushed match's report judged again (`recordReportFindings`, without the
 * § 15 (3) sanction — see the file comment), under its round lock in its own
 * short transaction.
 */
export async function judgePushedReport(client: PrismaClient, tournamentId: string, matchId: string, now: Date): Promise<void> {
  const match = await client.teamPairing.findUnique({ where: { id: matchId }, select: { roundId: true } });
  if (!match) return;
  await client.$transaction(async (tx) => {
    const status = await lockRound(tx, match.roundId);
    if (status === null) return;
    await recordReportFindings(tx, { tournamentId, matchId, now, writesResults: false });
  });
}

async function recheckLineups(
  client: PrismaClient,
  division: Prisma.TournamentGetPayload<{ select: typeof LINEUP_DIVISION_SELECT }>,
  recheck: { matchIds: readonly string[]; since: Date | null },
): Promise<{ notices: LineupNotice[]; rechecked: string[]; judged: string[] }> {
  const tournamentId = division.id;
  const none: { notices: LineupNotice[]; rechecked: string[]; judged: string[] } = { notices: [], rechecked: [], judged: [] };
  const matchIds = new Set(recheck.matchIds);

  // Squad entries changed online since the previous push (or the checkout).
  const season = await liveSeasonOf(client, division);
  if (season && recheck.since) {
    const changed = await client.squadEntry.findMany({ where: { eventId: season.id, updatedAt: { gte: recheck.since } }, select: { id: true } });
    if (changed.length > 0) {
      const ids = new Set(changed.map((e) => e.id));
      const lineups = await client.matchLineup.findMany({ where: { tournamentId }, select: { teamPairingId: true, entries: true } });
      for (const l of lineups) {
        if (readLineupEntries(l.entries).some((e) => e.squadEntryId !== null && ids.has(e.squadEntryId))) matchIds.add(l.teamPairingId);
      }
    }
  }
  if (matchIds.size === 0) return none;

  const contexts: MatchLineupContext[] = [];
  for (const id of matchIds) {
    const ctx = await client.$transaction((tx) => loadMatchLineupContext(tx, division, id));
    if (ctx) contexts.push(ctx);
  }
  if (contexts.length === 0) return none;
  const inputs = contexts.map((ctx) => matchLineupInput(ctx));

  // The season's rows, once for every re-checked match.
  const { scope, tournamentIds } = await crossTeamScope(client, division, contexts.find((c) => c.season)?.season ?? null);
  const persons = inputs.flatMap((input) => [...(input.home?.seats ?? []), ...(input.away?.seats ?? [])].map((s) => s.person));
  const rows = await loadCrossTeamRows(client, { tournamentIds, persons });

  const notices: LineupNotice[] = [];
  const judged: string[] = [];
  const now = new Date();
  for (const [i, ctx] of contexts.entries()) {
    const cross = crossTeamFactsOf(rows, { scope, ...crossTeamMatchOf(ctx) });
    const violations = checkMatchLineups(inputs[i], ctx.settings, cross);
    notices.push(...lineupNoticesOf(ctx, violations));
    if (ctx.settings.violations === "WARN") {
      try {
        await writePushedFindings(client, ctx, violations, now);
        judged.push(ctx.match.id);
      } catch (err) {
        console.error("[lineup-recheck] findings not written for match", ctx.match.id, err);
      }
    }
  }
  return {
    notices: notices.sort((a, b) => a.roundNumber - b.roundNumber || a.matchId.localeCompare(b.matchId) || a.side.localeCompare(b.side)),
    rechecked: [...recheck.matchIds],
    judged,
  };
}

/**
 * The findings of a pushed match's lineups (WARN): the re-check's violations
 * of each side as stage `lineup` findings (a rule the lineup accepted:
 * accepted by its submitter), then the results judged (`recordReportFindings`).
 * Under the match's round lock; a lineup changed meanwhile is judged by its
 * own writer.
 */
export async function writePushedFindings(client: PrismaClient, ctx: MatchLineupContext, violations: readonly LineupViolation[], now: Date): Promise<void> {
  await client.$transaction(async (tx) => {
    const status = await lockRound(tx, ctx.match.roundId);
    if (status === null) return;
    const rows = await tx.matchLineup.findMany({ where: { teamPairingId: ctx.match.id }, select: { id: true, side: true, submittedAt: true } });
    for (const side of ["home", "away"] as const) {
      const stored = ctx.lineups[side];
      const row = rows.find((r) => (r.side === "HOME" ? "home" : "away") === side);
      if (!stored || !row || row.submittedAt.toISOString() !== stored.submittedAt) continue;
      const own = violations.filter((v) => v.side === side && !RESULT_RULES.has(v.rule));
      const names = personNames(stored.entries);
      const fresh = [
        ...findingsOfViolations(own.filter((v) => !isAccepted(v, stored.acceptedRules)), { side, stage: "lineup", names, now }),
        ...findingsOfViolations(own.filter((v) => isAccepted(v, stored.acceptedRules)), { side, stage: "lineup", names, now, accepted: { byId: stored.submittedById } }),
      ];
      const next = replaceStageFindings(stored.findings, "lineup", fresh);
      if (sameFindings(stored.findings, next)) continue;
      await tx.matchLineup.update({
        where: { id: row.id },
        data: { findings: (findingsValue(next) ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull },
      });
    }
    await recordReportFindings(tx, { tournamentId: ctx.division.id, matchId: ctx.match.id, now, writesResults: false });
  });
}

/**
 * The players the binary materialised from its minimal squad snapshot
 * (`snapshotEntryOf`: no birth date, e-mail, sex, federation) get those facts
 * from the live squad entry after the push (review finding M2): only a column
 * still empty is filled, never one the arbiter set offline. Three queries; a
 * division outside a live season is left alone. Returns the rows written.
 * Final review M3: an erased row (`profileConsent` OPT_OUT) is never filled,
 * an entry fills only a player of a team of the entry's club (the pushed
 * `squadEntryId` has no foreign key), and the e-mail is not filled (M1: it is
 * the club's contact data).
 */
export async function fillMaterialisedPlayers(client: PrismaClient, tournamentId: string): Promise<number> {
  const division = await client.tournament.findUnique({ where: { id: tournamentId }, select: LINEUP_DIVISION_SELECT });
  if (!division || !isLineupDivision(division)) return 0;
  const season = await liveSeasonOf(client, division);
  if (!season) return 0;
  const players = await client.player.findMany({
    where: {
      tournamentId,
      squadEntryId: { not: null },
      profileConsent: { not: "OPT_OUT" },
      OR: [{ birthDate: null }, { sex: null }, { federation: null }],
    },
    select: { id: true, squadEntryId: true, birthDate: true, sex: true, federation: true, teamMember: { select: { team: { select: { leagueClubId: true } } } } },
  });
  if (players.length === 0) return 0;
  const live = await client.squadEntry.findMany({
    where: { eventId: season.id, id: { in: [...new Set(players.map((p) => p.squadEntryId!))] } },
    select: { id: true, leagueClubId: true, birthDate: true, sex: true, federation: true },
  });
  const byId = new Map(live.map((e) => [e.id, e]));
  let written = 0;
  for (const p of players) {
    const e = byId.get(p.squadEntryId!);
    if (!e || p.teamMember?.team.leagueClubId !== e.leagueClubId) continue;
    const data = {
      ...(p.birthDate === null && e.birthDate !== null ? { birthDate: e.birthDate } : {}),
      ...(p.sex === null && e.sex !== null ? { sex: e.sex } : {}),
      ...(p.federation === null && e.federation !== null ? { federation: e.federation } : {}),
    };
    if (Object.keys(data).length === 0) continue;
    await client.player.update({ where: { id: p.id }, data });
    written++;
  }
  return written;
}
