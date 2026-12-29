/**
 * The findings of a reported match (league WTO port, phase 4; rule text
 * docs/plans/league-wto-rules.md): when a match's results are written by a
 * captain's report or by the director, the rules that can only be judged
 * with results, dates and the other matches of the season are judged again
 * and stored on the two lineups (`MatchLineup.findings`, stage `report`).
 * Never a refusal.
 *
 * - § 12 (4) one team per Spieltag (`sameDay`: the weekend as one day, the
 *   original day of a postponed match too), § 14 (3) Satz 4 the forfeits
 *   within the team (`forfeitCap`), § 12 (3) the lock-in (`lockIn`) — with
 *   the nominations and results as they stand now;
 * - § 15 (3) Satz 1: a side with fewer than `minPlayers` players at the
 *   boards loses the match by forfeit on every board. Under the violation
 *   mode WARN this is applied as the director's official score
 *   (`officialResult`; the played results stay for DWZ, § 15 (3) Satz 6) and
 *   marked `sanction: "applied"`; the director lifts it by clearing the
 *   official score (`sanction: "lifted"`, never applied again). Under HOLD,
 *   and when both sides are short (Satz 2 names only a double no-show), the
 *   finding is recorded and the director decides.
 *
 * The other sanctions of § 15 (3) Satz 3 / 4 (players nominated too low, a
 * player of a postponed match in two teams) and § 15 (4) (an ineligible
 * player: 0:8) are the director's ("Dies muss von der zuständigen
 * Spielleitung korrigiert werden"): his one click (`directorSanctionTx`,
 * planned by `sanctionPlan` in sanctions.ts), never automatic.
 *
 * Which of two nominations on one Spieltag is the wrong one (§ 15 (4)
 * Satz 3, § 15 (3) Satz 4) depends on where the player actually played and
 * on the other match's date: the report stage judges the cross-team rules
 * anew and replaces their open findings of the lineup stage
 * (`supersededAtReport`); a report also re-judges the matches it shares a
 * Spieltag nomination with, after the commit (`recheckSameDayPartners`).
 *
 * Under the match's round lock (the report writers hold it); reads the
 * season's rows through `loadMatchCrossTeamFacts`.
 */
import { Prisma, type GameResult, type PrismaClient } from "@/generated/prisma/client";
import { lockRound } from "@/lib/rounds/lock";
import {
  findingsOfViolations,
  findingsValue,
  readFindings,
  lineupStageOnly,
  playersAtBoards,
  replaceStageFindings,
  sameFindings,
  shortSide,
  shortSideOfficialResults,
  officialFindingsJson,
  type LineupFinding,
  type OfficialFindingJson,
} from "./lineup-findings";
import { personNames } from "./lineup-apply";
import { LINEUP_DIVISION_SELECT, loadMatchCrossTeamFacts, loadMatchLineupContext, matchLineupInput, boardOutcomes } from "./lineup-load";
import { CROSS_TEAM_RULES, checkMatchLineups, ruleApplies, teamListPosition, type LineupSideKey } from "./lineup-rules";
import { nominatedTooLow, sanctionOption, sanctionPlan, type SanctionOption, type SanctionPlan } from "./sanctions";
import { isLineupDivision } from "./lineup-mode";
import { setOfficialResults } from "./match-report-apply";

type Tx = Prisma.TransactionClient;

export interface ReportFindingsOutcome {
  /** Findings of the stage `report` now stored, per side. */
  counts: { home: number; away: number };
  /** § 15 (3): the side whose match was scored lost by the automatic sanction now (null: none applied now). */
  sanctioned: LineupSideKey | null;
  /** The automatic sanction was taken back (the side is no longer short). */
  sanctionRemoved: boolean;
}

const NONE: ReportFindingsOutcome = { counts: { home: 0, away: 0 }, sanctioned: null, sanctionRemoved: false };

/**
 * Judge a reported match again and store the findings (see the file comment).
 * `writesResults`: the step wrote results (a captain's entry, the director's
 * entry or correction) — only then may the § 15 (3) sanction be applied or
 * taken back; an approval without corrections only records.
 */
export async function recordReportFindings(
  tx: Tx,
  input: { tournamentId: string; matchId: string; now: Date; writesResults: boolean },
): Promise<ReportFindingsOutcome> {
  const division = await tx.tournament.findUnique({ where: { id: input.tournamentId }, select: LINEUP_DIVISION_SELECT });
  if (!division || !isLineupDivision(division)) return NONE;
  const ctx = await loadMatchLineupContext(tx, division, input.matchId);
  if (!ctx || ctx.match.awayTeamId === null || !ctx.lineups.home || !ctx.lineups.away) return NONE;
  await liftClearedSanctions(tx, ctx, input.now);
  const boards = ctx.match.boardPairings;
  if (boards.length === 0 || boards.some((b) => b.result === "NOT_PLAYED")) return NONE;

  const lineupInput = matchLineupInput(ctx);
  const cross = await loadMatchCrossTeamFacts(tx, ctx, lineupInput);
  const violations = checkMatchLineups(lineupInput, ctx.settings, cross).filter((v) => CROSS_TEAM_RULES.has(v.rule));

  // § 15 (3) Satz 1: the players who appeared at the boards.
  const outcomes = boardOutcomes(boards);
  const min = ruleApplies(ctx.settings, "minPlayers") ? ctx.settings.minPlayers : null;
  const present = { home: playersAtBoards(boards, "home", outcomes), away: playersAtBoards(boards, "away", outcomes) };
  const short = shortSide(present, min);

  const out: ReportFindingsOutcome = { counts: { home: 0, away: 0 }, sanctioned: null, sanctionRemoved: false };
  const before = { home: ctx.lineups.home.findings, away: ctx.lineups.away.findings };
  const next: Record<LineupSideKey, LineupFinding[]> = { home: [], away: [] };
  for (const side of ["home", "away"] as const) {
    const names = personNames(ctx.lineups[side]!.entries);
    const fresh = findingsOfViolations(violations, { side, stage: "report", names, now: input.now });
    if (short === side || short === "both") {
      fresh.push({
        rule: "minPlayers",
        stage: "report",
        board: null,
        name: null,
        params: { count: present[side], limit: min! },
        foundAt: input.now.toISOString(),
        acceptedById: null,
        acceptedAt: null,
      });
    }
    next[side] = replaceStageFindings(supersededAtReport(before[side]), "report", fresh);
    out.counts[side] = next[side].filter((f) => f.stage === "report").length;
  }

  // The automatic sanction: WARN, a result written, exactly one side short.
  if (input.writesResults && ctx.settings.violations === "WARN") {
    const target = short === "home" || short === "away" ? short : null;
    const hadApplied =
      (["home", "away"] as const).find((side) => before[side].some((f) => f.stage === "report" && f.rule === "minPlayers" && f.sanction === "applied")) ?? null;
    if (hadApplied !== null && hadApplied !== target) {
      // No longer short (a corrected result): the automatic official score goes.
      await setOfficialResults(tx, ctx.match.id, boards.map((b) => ({ boardPairingId: b.id, officialResult: null as GameResult | null })));
      out.sanctionRemoved = true;
    }
    if (target !== null) {
      const f = next[target].find((x) => x.stage === "report" && x.rule === "minPlayers")!;
      if (f.sanction !== "lifted") {
        // (Re-)written: a correction may have changed a board's colours or result.
        await setOfficialResults(tx, ctx.match.id, shortSideOfficialResults(boards, target));
        if (f.sanction !== "applied") out.sanctioned = target;
        f.sanction = "applied";
      }
    }
  }

  for (const side of ["home", "away"] as const) {
    if (sameFindings(before[side], next[side])) continue;
    await tx.matchLineup.update({
      where: { id: ctx.lineups[side]!.id },
      data: { findings: (findingsValue(next[side]) ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull },
    });
  }
  return out;
}

/**
 * A director's sanction whose official score is gone (a board cleared to
 * NOT_PLAYED loses its official score, `results/apply.ts`) counts as lifted:
 * the findings say what the boards say. Updates the context's lineups too.
 */
async function liftClearedSanctions(tx: Tx, ctx: NonNullable<Awaited<ReturnType<typeof loadMatchLineupContext>>>, now: Date): Promise<void> {
  const sides = (["home", "away"] as const).filter((side) =>
    ctx.lineups[side]?.findings.some((f) => f.sanction === "applied" && f.sanctionById !== undefined),
  );
  if (sides.length === 0) return;
  const rows = await tx.boardPairing.findMany({ where: { teamPairingId: ctx.match.id }, select: { boardNumber: true, officialResult: true } });
  const cleared = new Set(rows.filter((r) => r.officialResult === null).map((r) => r.boardNumber));
  const present = new Set(rows.map((r) => r.boardNumber));
  for (const side of sides) {
    const lineup = ctx.lineups[side]!;
    let changed = false;
    for (const f of lineup.findings) {
      if (f.sanction !== "applied" || f.sanctionById === undefined) continue;
      if (!(f.sanctionBoards ?? []).some((b) => cleared.has(b) || !present.has(b))) continue;
      Object.assign(f, { sanction: "lifted", sanctionById: null, sanctionAt: now.toISOString() });
      changed = true;
    }
    if (changed) await tx.matchLineup.update({ where: { id: lineup.id }, data: { findings: lineup.findings as unknown as Prisma.InputJsonValue } });
  }
}

/**
 * The cross-team findings of the lineup stage the report stage judges anew
 * (open ones only: an acceptance or a sanction stays): which side of a
 * Spieltag nomination is wrong is known only with the results.
 */
function supersededAtReport(findings: readonly LineupFinding[]): LineupFinding[] {
  return findings.filter((f) => !(f.stage === "lineup" && CROSS_TEAM_RULES.has(f.rule) && f.acceptedAt === null && f.sanction === undefined));
}

/**
 * The director cleared official scores of a match (the `official` report
 * step): a sanction whose boards he cleared counts as lifted — the automatic
 * § 15 (3) Satz 1 one is not applied again by a later result write, the
 * director's own ones (`directorSanctionTx`) are marked lifted by him. Under
 * the round lock.
 */
export async function liftSanctionsOfMatch(
  tx: Tx,
  matchId: string,
  boards: readonly { boardPairingId: string; officialResult: GameResult | null }[],
  userId: string | null = null,
  now: Date = new Date(),
): Promise<boolean> {
  if (!boards.some((b) => b.officialResult === null)) return false;
  const cleared = new Set(boards.filter((b) => b.officialResult === null).map((b) => b.boardPairingId));
  const rows = await tx.boardPairing.findMany({ where: { teamPairingId: matchId }, select: { id: true, boardNumber: true } });
  const clearedNumbers = new Set(rows.filter((r) => cleared.has(r.id)).map((r) => r.boardNumber));
  const lineups = await tx.matchLineup.findMany({ where: { teamPairingId: matchId }, select: { id: true, findings: true } });
  let lifted = false;
  for (const l of lineups) {
    const findings = readFindings(l.findings);
    let changed = false;
    for (const f of findings) {
      if (f.stage === "report" && f.rule === "minPlayers" && f.sanction === "applied") {
        f.sanction = "lifted";
        changed = true;
      } else if (f.sanction === "applied" && f.sanctionById !== undefined && (f.sanctionBoards ?? []).some((b) => clearedNumbers.has(b))) {
        Object.assign(f, { sanction: "lifted", sanctionById: userId, sanctionAt: now.toISOString() });
        changed = true;
      }
    }
    if (changed) {
      lifted = true;
      await tx.matchLineup.update({ where: { id: l.id }, data: { findings: findings as unknown as Prisma.InputJsonValue } });
    }
  }
  return lifted;
}

/**
 * The director's result entry through the rounds PATCH (a lineup division):
 * every match one of the written boards belongs to is judged again
 * (`recordReportFindings`, the results written). Under the round lock.
 */
export async function recordReportFindingsOfBoards(
  tx: Tx,
  input: { tournamentId: string; boardIds: readonly string[]; now: Date },
): Promise<void> {
  if (input.boardIds.length === 0) return;
  const rows = await tx.boardPairing.findMany({ where: { id: { in: [...input.boardIds] } }, select: { teamPairingId: true } });
  for (const matchId of [...new Set(rows.map((r) => r.teamPairingId))].sort()) {
    await recordReportFindings(tx, { tournamentId: input.tournamentId, matchId, now: input.now, writesResults: true });
  }
}

/**
 * A stored list with only its submission's findings (stage `lineup`), as a
 * JSON column value: the lineup is kept but its match's boards are rebuilt
 * (the team pairing editor), so the findings of a report go with the results.
 */
export function lineupStageFindingsValue(stored: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  const kept = findingsValue(lineupStageOnly(readFindings(stored)));
  return kept ? (kept as unknown as Prisma.InputJsonValue) : Prisma.DbNull;
}

/**
 * The findings of a match's two lineups for the director's match card
 * (`GET team-matches/[matchId]/report`): per side, without who accepted them.
 */
export async function loadMatchFindingsJson(
  client: Prisma.TransactionClient,
  matchId: string,
): Promise<{ home: OfficialFindingJson[]; away: OfficialFindingJson[] }> {
  const rows = await client.matchLineup.findMany({ where: { teamPairingId: matchId }, select: { side: true, findings: true } });
  const of = (side: "HOME" | "AWAY") => officialFindingsJson(readFindings(rows.find((r) => r.side === side)?.findings ?? null));
  return { home: of("HOME"), away: of("AWAY") };
}

/**
 * The director's sanction step for one side's findings (§ 15 (4) Satz 1 / § 15 (3)
 * Satz 3; `sanctionPlan`): the official score written or cleared, the side's
 * findings marked. Under the match's round lock (the caller holds it). A
 * refusal writes nothing.
 */
export async function directorSanctionTx(
  tx: Tx,
  input: { tournamentId: string; matchId: string; side: LineupSideKey; lift: boolean; userId: string | null; now: Date },
): Promise<SanctionPlan> {
  const division = await tx.tournament.findUnique({ where: { id: input.tournamentId }, select: LINEUP_DIVISION_SELECT });
  if (!division || !isLineupDivision(division)) return { ok: false, code: "reportSanctionNone" };
  const ctx = await loadMatchLineupContext(tx, division, input.matchId);
  const own = ctx?.lineups[input.side];
  if (!ctx || !own) return { ok: false, code: "reportSanctionNone" };
  const otherSide: LineupSideKey = input.side === "home" ? "away" : "home";
  const tooLow = tooLowOf(ctx, input.side);
  const plan = sanctionPlan({
    side: input.side,
    lift: input.lift,
    own: own.findings,
    other: ctx.lineups[otherSide]?.findings ?? [],
    boards: ctx.match.boardPairings.map((b) => ({ id: b.id, boardNumber: b.boardNumber, result: b.result, whiteIsHome: b.whiteIsHome })),
    tooLow,
    userId: input.userId,
    now: input.now,
  });
  if (!plan.ok) return plan;
  if (plan.official.length > 0) await setOfficialResults(tx, ctx.match.id, plan.official);
  await tx.matchLineup.update({
    where: { id: own.id },
    data: { findings: (findingsValue(plan.findings) ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull },
  });
  return plan;
}

/**
 * After a report committed: the matches whose lineups name one of this
 * match's players on the same Spieltag are judged again (stage `report`,
 * without writing results), so the `sameDay` finding sits on the wrong
 * nomination only (§ 15 (4) Satz 3: where he actually played is known now).
 * Each partner in its own short transaction under its round lock; a partner
 * without a complete report is left (`recordReportFindings` judges it at its
 * own report). Errors cost the re-check, never the report.
 */
export async function recheckSameDayPartners(client: PrismaClient, input: { tournamentId: string; matchId: string; now: Date }): Promise<void> {
  try {
    const division = await client.tournament.findUnique({ where: { id: input.tournamentId }, select: LINEUP_DIVISION_SELECT });
    if (!division || !isLineupDivision(division)) return;
    const ctx = await loadMatchLineupContext(client, division, input.matchId);
    if (!ctx) return;
    const cross = await loadMatchCrossTeamFacts(client, ctx, matchLineupInput(ctx));
    const partners = new Set<string>();
    for (const list of cross.sameDayConflicts?.values() ?? []) for (const c of list) partners.add(c.matchId);
    partners.delete(input.matchId);
    for (const matchId of [...partners].sort()) {
      const m = await client.teamPairing.findUnique({ where: { id: matchId }, select: { roundId: true, round: { select: { tournamentId: true } } } });
      if (!m) continue;
      await client.$transaction(async (tx) => {
        if ((await lockRound(tx, m.roundId)) === null) return;
        await recordReportFindings(tx, { tournamentId: m.round.tournamentId, matchId, now: input.now, writesResults: false });
      });
    }
  } catch (err) {
    console.error("[report-findings] same-Spieltag partners not re-judged for match", input.matchId, err);
  }
}

/** `recheckSameDayPartners` for every match a director's result entry (rounds PATCH) wrote boards of. */
export async function recheckSameDayPartnersOfBoards(client: PrismaClient, input: { tournamentId: string; boardIds: readonly string[]; now: Date }): Promise<void> {
  if (input.boardIds.length === 0) return;
  const rows = await client.boardPairing.findMany({ where: { id: { in: [...input.boardIds] } }, select: { teamPairingId: true } });
  for (const matchId of [...new Set(rows.map((r) => r.teamPairingId))].sort()) {
    await recheckSameDayPartners(client, { tournamentId: input.tournamentId, matchId, now: input.now });
  }
}

/** The boards of a side's players nominated too low (§ 15 (3) Satz 3) in its stored lineup. */
function tooLowOf(ctx: NonNullable<Awaited<ReturnType<typeof loadMatchLineupContext>>>, side: LineupSideKey): number[] {
  const sideInput = matchLineupInput(ctx)[side];
  return sideInput ? nominatedTooLow(sideInput.seats.map((seat) => ({ board: seat.board, position: teamListPosition(sideInput, seat) }))) : [];
}

/**
 * The director's sanction buttons of a match (`GET team-matches/[matchId]/report`):
 * per side the sanction its findings call for and whether it stands
 * (`sanctionOption`). Boards still open: nothing offered yet.
 */
export async function loadMatchSanctionOptions(
  client: Prisma.TransactionClient,
  tournamentId: string,
  matchId: string,
): Promise<{ home: SanctionOption | null; away: SanctionOption | null }> {
  const none = { home: null, away: null };
  const division = await client.tournament.findUnique({ where: { id: tournamentId }, select: LINEUP_DIVISION_SELECT });
  if (!division || !isLineupDivision(division)) return none;
  const ctx = await loadMatchLineupContext(client, division, matchId);
  if (!ctx) return none;
  const boards = ctx.match.boardPairings;
  const decided = boards.length > 0 && boards.every((b) => b.result !== "NOT_PLAYED");
  const numbers = boards.map((b) => b.boardNumber);
  const of = (side: LineupSideKey) => {
    const lineup = ctx.lineups[side];
    if (!lineup) return null;
    const option = sanctionOption(lineup.findings, tooLowOf(ctx, side), numbers);
    return option && (option.applied || decided) ? option : null;
  };
  return { home: of("home"), away: of("away") };
}
