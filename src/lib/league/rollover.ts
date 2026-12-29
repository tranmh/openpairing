/**
 * The season rollover (docs/plans/team-leagues.md, Phase 2; the SVW WTO
 * § 11 rules: docs/plans/league-wto-port.md, phase 6, rule text
 * docs/plans/league-wto-rules.md): from a finished season, the next one — the
 * same divisions, the teams that stay, the promoted ones one level up (into
 * the division above, `parentDivisionId`), the relegated ones one level down
 * (into the division below).
 *
 * `planSeasonRollover` is pure: it takes each division's final table and
 * answers the plan with every refusal that stops it, each explained (a code
 * with its params; the i18n keys are `leagueRollover.refusal.<code>`). Nothing
 * is written unless the plan has no refusal (`applySeasonRollover`,
 * ./rollover-apply.ts).
 *
 * The rules:
 * - Only a LEAGUE_SEASON rolls over, once (`ALREADY_ROLLED_OVER`), and every
 *   division must be finished (`DIVISION_NOT_FINISHED`: status COMPLETED).
 * - The zones are read from the division's final table (`divisionZones`; a
 *   multi-stage division: the pipeline's final ranking, none while it is
 *   undecided or played in groups: `NO_FINAL_TABLE`): a shared rank across a zone
 *   border must be decided first (`ZONE_UNDECIDED`) — by the play-off division
 *   or by the director's `tieDecisions` (the order of the tied teams, e.g.
 *   after a Stichkampf or the lot). A team knockout (a cup) has no zones: its
 *   teams stay.
 * - A promoted team goes to the division above; from a division without one it
 *   leaves the season upwards (to a league outside it: `LEAVES_UP`).
 * - A relegated team goes to the division below: the only one, or the one the
 *   director chose (`relegationTargets`) when there are several
 *   (`RELEGATION_TARGET_NEEDED`); from a division without one it leaves the
 *   season downwards (`LEAVES_DOWN`).
 * - **Withdrawn teams** (§ 11 (3) S. 1–2) are relegated **in addition** to the
 *   relegation places and whatever the division's places (a division without
 *   relegation places relegates them too); the division below "then plays
 *   with one more team": an arriving withdrawn team is not compensated by the
 *   target-size arithmetic below. A withdrawn team of the bottom division
 *   leaves downwards; S. 3 (it waives the lower class) is the director's
 *   placement "does not enter". S. 4 (withdrawn before round 1,
 *   `withdrawnBeforeStart`: `Team.withdrawnAfterRound` 0): the division
 *   relegates one team fewer (fixed counts; a target size counts it by
 *   itself, the division having played one short). The date condition of
 *   S. 4 ("nach dem 01.06.") is not modelled: the director names the round.
 * - **How many go down** (§ 11 (1), (2)): without a `targetSize` the
 *   division's `relegationSlots` (less the § 11 (4) and S. 4 reductions);
 *   with one, as many as the division would hold above its target next
 *   season (its teams that stay and its promotion places, the teams promoted
 *   into it, the teams relegated into it from above — withdrawn ones left out
 *   — and the teams coming down from outside the season, `relegatedIn`): so a
 *   division relegates fewer than its nominal places when fewer come down
 *   (§ 11 (2) S. 6), never fewer than none, and at most `relegationMax`
 *   (§ 11 (2) S. 7: with more coming down it grows — `RELEGATION_CAPPED`).
 *   The bottom division (no division below) relegates no team beyond its
 *   places: above its target is a notice (`ABOVE_TARGET`). A division below
 *   its target is a notice (`BELOW_TARGET`). Worked out top-down to a
 *   fixpoint (a team relegated more from above can push the division below
 *   over its target in turn).
 * - A division may not take in more promoted teams than places become free
 *   in it (`PROMOTION_EXCEEDS_RELEGATION`).
 * - **Declined promotion** (§ 11 (4)): "Verzichtet ein Aufsteiger auf den
 *   Aufstieg, steigt der erste Nichtaufsteiger als Nachrücker auf. Verzichtet
 *   auch der, wird die Zahl der Absteiger um 1 verringert. Verzichtet auch
 *   dieser steigt der 2. Nachrücker auf." A declined place passes to the next
 *   eligible team (the Nachrücker); a Nachrücker who declines too makes the
 *   division above relegate one team fewer — its best relegated team stays
 *   (a `reprieve`); if that team ("dieser": the one the reduction would keep
 *   up) waives staying (`declinedReprieves`), it goes down after all and the
 *   next Nachrücker comes up — and so on. From the top division the reduction
 *   concerns a league outside the season (noted, nothing to keep up).
 * - A promotion place passes on as well when a team of its club would play
 *   in the division it comes up to (`CLUB_TEAM`, computed to a fixpoint: of
 *   two promoted club teams the higher number yields) and for a joint team
 *   (Spielgemeinschaft, `secondLeagueClubId`) of a division whose
 *   `jointTeamsPromote` is off (§ 7 (3), `JOINT_TEAM`). A substitute never
 *   comes from the relegation zone; a rank it shares with the next eligible
 *   team is undecided (`ZONE_UNDECIDED`). Team I relegated into team II's
 *   division while team II comes up is a swap: allowed, with a notice.
 * - A team relegated into a division where a team of its club plays stays a
 *   refusal (`CLUB_TEAMS_SAME_DIVISION`): the regulations differ there.
 * - Play-off places (Phase 2b, finding P14) are decided by the division's
 *   play-off division (`playoffDivisionId`); see `playoffOutcomes`. A play-off
 *   division is not copied into the next season (`playoffDivisions`).
 * - **The director's review** (`placements`): per team its division of the
 *   next season, or null = it does not enter; overrides the proposal
 *   (`PLACED` / `NOT_ENTERED`, the proposal kept in `proposedDivisionId`) and
 *   settles a relegation target still to choose. A placement naming a team or
 *   division outside the plan, or a team twice: `PLACEMENT_INVALID`.
 *
 * Pure: no database access.
 */
import { hasLeagueTableZones, isLeagueDivisionType } from "@/lib/tournament-types";
import { compareDivisions, playoffDivisionIsDivision } from "./season";
import { divisionZones, hasZones, type ZoneMark } from "./zones";

export type RolloverMovement = "STAYS" | "PROMOTED" | "RELEGATED" | "LEAVES_UP" | "LEAVES_DOWN" | "PLACED" | "NOT_ENTERED";

export interface RolloverTeamInput {
  id: string;
  name: string;
  shortName: string | null;
  leagueClubId: string | null;
  /** A joint team's second club (league WTO port, phase 2; § 7 (5): carried into the next season). */
  secondLeagueClubId?: string | null;
  clubTeamNumber: number | null;
  /** Final review B3: delegated to the club's admins (carried with the officials). */
  clubAdminsDelegated?: boolean;
}

export interface RolloverDivisionInput {
  id: string;
  name: string;
  type: string;
  status: string;
  leagueLevel: number | null;
  promotionSlots: number | null;
  relegationSlots: number | null;
  parentDivisionId: string | null;
  /** Phase 2b: play-off places (the PLAYOFF marker) and the division deciding them. */
  promotionPlayoff?: boolean;
  relegationPlayoff?: boolean;
  playoffDivisionId?: string | null;
  /** Phase 2b: the division's size next season (null: no target). */
  targetSize?: number | null;
  /** League WTO port, phase 6 (§ 11 (2) S. 7): the most teams that go down; null = no ceiling. */
  relegationMax?: number | null;
  /** § 7 (3): a joint team may be promoted out of this division (`leagueSquadRules.jointTeamsPromote`). */
  jointTeamsPromote?: boolean;
  teams: readonly RolloverTeamInput[];
  /** The final table (rank order, shared ranks adjacent); empty for a team knockout. */
  standings: readonly RolloverStandingsRow[];
  /**
   * The division has no final table to read zones from (`loadDivisionFinalTable`):
   * a pipeline not decided yet, or a table played in groups.
   */
  finalTableProblem?: "UNDECIDED" | "GROUPED";
}

export interface RolloverStandingsRow {
  teamId: string;
  rank: number;
  withdrawn?: boolean;
  /** § 11 (3) S. 4: withdrawn before round 1 (`Team.withdrawnAfterRound` 0). */
  withdrawnBeforeStart?: boolean;
}

/** The director's placement of a team in the next season (null = it does not enter). */
export interface RolloverPlacementInput {
  teamId: string;
  divisionId: string | null;
}

export interface RolloverInput {
  season: { id: string; kind: string; hasNextSeason: boolean };
  divisions: readonly RolloverDivisionInput[];
  /** Team id → the division below it goes to, where its division has several. */
  relegationTargets?: Readonly<Record<string, string>>;
  /** Teams that waive their promotion place (the director's entry): it passes to the next eligible team. */
  declinedPromotions?: readonly string[];
  /** § 11 (4) S. 3: teams kept up by a reduction that waive staying (they go down; the next Nachrücker comes up). */
  declinedReprieves?: readonly string[];
  /** § 11 (1), (2): division id → teams coming down into it from a league outside the season. */
  relegatedIn?: Readonly<Record<string, number>>;
  /** The director's final placements (override the proposal). */
  placements?: readonly RolloverPlacementInput[];
  /** Division id → tied teams in the order the director decided (best first). */
  tieDecisions?: Readonly<Record<string, readonly string[]>>;
}

export interface RolloverTeamPlan extends RolloverTeamInput {
  fromDivisionId: string;
  movement: RolloverMovement;
  /** The source division (this season) whose copy the team plays in next season; null = it leaves. */
  toDivisionId: string | null;
  /** Its final rank (null: a team knockout, or a team missing from the table). */
  rank: number | null;
  /** Withdrawn during the season (§ 11 (3)). */
  withdrawn?: boolean;
  /** A director's placement: the proposal it overrides (division and movement). */
  proposedDivisionId?: string | null;
  proposedMovement?: RolloverMovement;
}

export interface RolloverDivisionPlan {
  sourceId: string;
  name: string;
  type: string;
  leagueLevel: number | null;
  parentSourceId: string | null;
  /** Next season's teams: those who stay (table order), then the ones relegated in, then the ones promoted in. */
  teams: RolloverTeamPlan[];
  /** Team count this season and next (next: the teams plus the places kept for teams from outside, `externalIn`). */
  sizeBefore: number;
  sizeAfter: number;
  /** Phase 2b: the division's size next season, when it has one. */
  targetSize?: number;
  /** Phase 6: the relegation places (nominal) and the teams that actually go down (withdrawn ones not counted). */
  relegationNominal: number;
  relegationCount: number;
  relegationMax?: number;
  /** Teams coming down from outside the season (`relegatedIn`). */
  externalIn: number;
  /** Withdrawn teams relegated into it (§ 11 (3) S. 2: it plays with one more each). */
  withdrawnIn: number;
}

export const ROLLOVER_REFUSAL_CODES = [
  "NOT_A_SEASON",
  "ALREADY_ROLLED_OVER",
  "NO_DIVISIONS",
  "DIVISION_NOT_FINISHED",
  "NO_FINAL_TABLE",
  "ZONE_UNDECIDED",
  "RELEGATION_TARGET_NEEDED",
  "RELEGATION_TARGET_INVALID",
  "PROMOTION_EXCEEDS_RELEGATION",
  "CLUB_TEAMS_SAME_DIVISION",
  "PLAYOFF_UNDECIDED",
  "PLAYOFF_DIVISION_IS_DIVISION",
  "PLACEMENT_INVALID",
  "TIE_DECISION_INVALID",
  "RELEGATED_IN_INVALID",
] as const;
export type RolloverRefusalCode = (typeof ROLLOVER_REFUSAL_CODES)[number];

export interface RolloverRefusal {
  code: RolloverRefusalCode;
  params: Record<string, string | number>;
  /** The division it concerns (for the dialog's grouping); absent for the season-level ones. */
  divisionId?: string;
  /** A relegation target to choose: the team and the divisions below it. */
  teamId?: string;
  /** RELEGATION_TARGET_*: the divisions below; ZONE_UNDECIDED: the tied teams (for a tie decision). */
  choices?: { id: string; name: string }[];
}

/** § 11 (4) S. 2 / S. 3: a Nachrücker declined too — the division above relegates one team fewer. */
export interface RolloverReprieve {
  /** The division above (null: a league outside the season). */
  divisionId: string | null;
  division: string | null;
  /** The team kept up (null: none left in its relegation zone, or outside the season). */
  teamId: string | null;
  team: string | null;
  /** S. 3: the team waived staying — it goes down, the next Nachrücker comes up. */
  declined: boolean;
  /** The declining Nachrücker and its division. */
  byTeamId: string;
  byTeam: string;
  fromDivisionId: string;
  fromDivision: string;
}

/** A promotion place passed on: the team that does not come up and the one that does instead. */
export interface RolloverSubstitution {
  divisionId: string;
  division: string;
  teamId: string;
  team: string;
  /** DECLINED: the director entered the waiver; CLUB_TEAM: a team of its club would play in the division above; JOINT_TEAM: § 7 (3). */
  reason: "DECLINED" | "CLUB_TEAM" | "JOINT_TEAM";
  /** CLUB_TEAM: the club's team it would meet, and the division. */
  other?: string;
  target?: string;
  /** Teams below the zone passed over before the substitute (declined, or blocked by their club as well). */
  passedOver?: string[];
  /** § 11 (4): the reductions on the way (a Nachrücker declined too). */
  reprieves?: RolloverReprieve[];
  /** Null: no eligible team is left, or a Nachrücker declined and the division above relegates one fewer. */
  substituteId: string | null;
  substitute: string | null;
}

export type RolloverNoticeCode =
  | "CLUB_TEAMS_SWAP"
  | "BELOW_TARGET"
  | "ABOVE_TARGET"
  | "PLAYOFF_DECIDED"
  | "WITHDRAWN_RELEGATED"
  | "WITHDRAWN_LEAVES"
  | "WITHDRAWN_BEFORE_START"
  | "RELEGATION_REDUCED"
  | "RELEGATION_CAPPED"
  | "EXTERNAL_IN"
  | "TIE_DECIDED"
  | "PLACED"
  | "NOT_ENTERED";

export interface RolloverNotice {
  code: RolloverNoticeCode;
  params: Record<string, string | number>;
}

/** A team relegated beyond the relegation places to keep its division at its target size (Phase 2b). */
export interface RolloverExtraRelegation {
  divisionId: string;
  division: string;
  teamId: string;
  team: string;
  rank: number | null;
  targetSize: number;
}

export interface RolloverPlan {
  divisions: RolloverDivisionPlan[];
  /** Teams that leave the season (up out of the top, down out of the bottom, not entered). */
  leaving: RolloverTeamPlan[];
  refusals: RolloverRefusal[];
  /** Promotion places passed to the next eligible team. */
  substitutions: RolloverSubstitution[];
  /** § 11 (4): the divisions relegating one fewer because a Nachrücker declined. */
  reprieves: RolloverReprieve[];
  /** Explained facts that do not stop the plan. */
  notices: RolloverNotice[];
  /** Teams relegated beyond the relegation places (a division above its target size). */
  extraRelegations: RolloverExtraRelegation[];
  /** Play-off divisions of this season: they decided places, they are not copied. */
  playoffDivisions: { sourceId: string; name: string }[];
}

interface CountInfo {
  nominal: number;
  count: number;
  /** A target size wanted more down than the ceiling allows (§ 11 (2) S. 7). */
  capped: boolean;
  max?: number;
}

const slots = (n: number | null | undefined) => (Number.isInteger(n) && (n as number) > 0 ? (n as number) : 0);

export function planSeasonRollover(input: RolloverInput): RolloverPlan {
  const refusals: RolloverRefusal[] = [];
  if (input.season.kind !== "LEAGUE_SEASON") refusals.push({ code: "NOT_A_SEASON", params: {} });
  if (input.season.hasNextSeason) refusals.push({ code: "ALREADY_ROLLED_OVER", params: {} });

  const all = input.divisions.filter((d) => isLeagueDivisionType(d.type));
  const allById = new Map(all.map((d) => [d.id, d]));
  // Play-off divisions decide places; they are not part of next season.
  const playoffIds = new Set(
    all.map((d) => d.playoffDivisionId).filter((id): id is string => Boolean(id && allById.has(id))),
  );
  const notices: RolloverNotice[] = [];
  const divisions = all
    .filter((d) => !playoffIds.has(d.id))
    .sort(compareDivisions)
    .map((d) => applyTieDecision(d, input.tieDecisions?.[d.id], refusals, notices));
  const playoffDivisions = [...playoffIds].map((id) => ({ sourceId: id, name: allById.get(id)!.name }));
  // A play-off division that is a regular division of the season (in the
  // tree, with places or a play-off of its own) would vanish from the next
  // season: refused (review finding 4; the settings refuse it too, this
  // catches rows written before that rule).
  for (const id of playoffIds) {
    const p = allById.get(id)!;
    if (playoffDivisionIsDivision(all, p)) {
      refusals.push({ code: "PLAYOFF_DIVISION_IS_DIVISION", params: { division: p.name }, divisionId: p.id });
    }
  }
  if (divisions.length === 0) {
    refusals.push({ code: "NO_DIVISIONS", params: {} });
    return { divisions: [], leaving: [], refusals, substitutions: [], reprieves: [], notices, extraRelegations: [], playoffDivisions };
  }
  const ids = new Set(divisions.map((d) => d.id));
  for (const id of Object.keys(input.tieDecisions ?? {})) {
    if (!ids.has(id)) refusals.push({ code: "TIE_DECISION_INVALID", params: { division: allById.get(id)?.name ?? id } });
  }
  const externalIn = new Map<string, number>();
  for (const [id, n] of Object.entries(input.relegatedIn ?? {})) {
    if (!ids.has(id)) refusals.push({ code: "RELEGATED_IN_INVALID", params: { division: allById.get(id)?.name ?? id } });
    else if (n > 0) externalIn.set(id, n);
  }
  const parentOf = (d: RolloverDivisionInput) =>
    d.parentDivisionId && ids.has(d.parentDivisionId) && d.parentDivisionId !== d.id ? d.parentDivisionId : null;
  const children = new Map<string, RolloverDivisionInput[]>();
  for (const d of divisions) {
    const p = parentOf(d);
    if (p) children.set(p, [...(children.get(p) ?? []), d]);
  }
  const byId = new Map(divisions.map((d) => [d.id, d]));
  const placed = new Set((input.placements ?? []).map((p) => p.teamId));

  // The play-off places, decided once.
  const playoffs = new Map<string, Map<string, PlayoffOutcome>>();
  for (const d of divisions) {
    if (d.status !== "COMPLETED") {
      refusals.push({ code: "DIVISION_NOT_FINISHED", params: { division: d.name }, divisionId: d.id });
    } else if (d.finalTableProblem && hasZones(d)) {
      refusals.push({ code: "NO_FINAL_TABLE", params: { division: d.name, reason: d.finalTableProblem }, divisionId: d.id });
    }
    const playoff = playoffOutcomes(d, d.playoffDivisionId ? allById.get(d.playoffDivisionId) : undefined);
    refusals.push(...playoff.refusals);
    notices.push(...playoff.notices);
    playoffs.set(d.id, playoff.outcomes);
  }

  // Worked out to a fixpoint: the relegation counts (target size, § 11 (4)
  // reductions) decide the zones; the zones decide who moves (promotion
  // waivers, club blocks, joint teams); the moves decide the counts of the
  // divisions below. A club block can be lifted by a team relegated more
  // (review finding 6: the swap), so the blocks are worked out again after
  // every change of the counts.
  const ctx: MoveContext = {
    divisions,
    parentOf,
    children,
    byId,
    input,
    declined: new Set(input.declinedPromotions ?? []),
    reprieveDeclined: new Set(input.declinedReprieves ?? []),
    placed,
  };
  let counts = new Map<string, CountInfo>(
    divisions.map((d) => [d.id, { nominal: slots(d.relegationSlots), count: slots(d.relegationSlots), capped: false }]),
  );
  let reductions = new Map<string, number>();
  let forced = new Set<string>();
  const clubBlocked = new Map<string, string>(); // team id → the club team it would meet
  const teamCount = input.divisions.reduce((n, d) => n + d.teams.length, 0);
  let tables = buildTables(divisions, playoffs, counts, forced);
  let pass = computeMoves(ctx, tables, clubBlocked, counts, reductions);
  for (let guard = 0; guard <= 4 * (teamCount + 1); guard++) {
    let changed = false;
    for (const [teamId, other] of promotionClubConflicts(pass.moves)) {
      if (!clubBlocked.has(teamId)) {
        clubBlocked.set(teamId, other);
        changed = true;
      }
    }
    if (!changed) {
      const next = relegationCounts(divisions, tables, pass.moves, pass.reductions, externalIn, children);
      const same =
        sameMap(next, counts, (a, b) => a.count === b.count) && sameSet(pass.forced, forced) && sameMap(pass.reductions, reductions, (a, b) => a === b);
      if (same) break;
      counts = next;
      forced = pass.forced;
      reductions = pass.reductions;
      clubBlocked.clear();
      tables = buildTables(divisions, playoffs, counts, forced);
    }
    pass = computeMoves(ctx, tables, clubBlocked, counts, reductions);
  }
  const finalCounts = relegationCounts(divisions, tables, pass.moves, pass.reductions, externalIn, children);
  const { substitutions, reprieves } = pass;
  refusals.push(...pass.refusals);

  // The director's placements: the final say per team.
  const moves = applyPlacements(pass.moves, input.placements ?? [], byId, refusals, notices);

  // Next season's divisions.
  const order: Record<RolloverMovement, number> = { STAYS: 0, RELEGATED: 1, PROMOTED: 2, PLACED: 3, LEAVES_UP: 4, LEAVES_DOWN: 4, NOT_ENTERED: 4 };
  const plans: RolloverDivisionPlan[] = divisions.map((d) => {
    const teams = moves
      .filter((m) => m.toDivisionId === d.id)
      .sort((a, b) => order[a.movement] - order[b.movement] || (a.rank ?? Infinity) - (b.rank ?? Infinity));
    const info = finalCounts.get(d.id)!;
    const ext = externalIn.get(d.id) ?? 0;
    return {
      sourceId: d.id,
      name: d.name,
      type: d.type,
      leagueLevel: d.leagueLevel,
      parentSourceId: parentOf(d),
      teams,
      sizeBefore: d.teams.length,
      sizeAfter: teams.length + ext,
      ...(d.targetSize ? { targetSize: d.targetSize } : {}),
      relegationNominal: info.nominal,
      relegationCount: info.count,
      ...(info.max !== undefined ? { relegationMax: info.max } : {}),
      externalIn: ext,
      withdrawnIn: teams.filter((t) => t.withdrawn && t.fromDivisionId !== d.id && t.movement === "RELEGATED").length,
    };
  });

  // A division takes in no more promoted teams than places become free in it:
  // its size (or target) — grown by the withdrawn teams arriving (§ 11 (3)
  // S. 2), the teams from outside and a capped relegation (§ 11 (2) S. 7) —
  // less the teams that stay or come down into it. A relegated team whose
  // target is still to choose is shown staying; it frees its place all the same.
  const pending = new Set(
    refusals.filter((r) => r.teamId && r.code.startsWith("RELEGATION_TARGET")).map((r) => r.teamId as string),
  );
  for (const plan of plans) {
    const promotedIn = plan.teams.filter((t) => t.movement === "PROMOTED").length;
    if (promotedIn === 0) continue;
    const others = plan.teams.filter((t) => t.movement !== "PROMOTED" && !pending.has(t.id)).length + plan.externalIn;
    // A capped relegation lets the division grow (§ 11 (2) S. 7): no limit then.
    if (plan.targetSize && finalCounts.get(plan.sourceId)!.capped) continue;
    const limit = (plan.targetSize ?? plan.sizeBefore + plan.externalIn) + plan.withdrawnIn;
    const places = Math.max(0, limit - others);
    if (promotedIn > places) {
      refusals.push({
        code: "PROMOTION_EXCEEDS_RELEGATION",
        params: { division: plan.name, promoted: promotedIn, places },
        divisionId: plan.sourceId,
      });
    }
  }

  for (const plan of plans) {
    if (plan.targetSize && plan.sizeAfter < plan.targetSize) {
      notices.push({ code: "BELOW_TARGET", params: { division: plan.name, size: plan.sizeAfter, target: plan.targetSize } });
    }
    // The bottom division has nowhere to relegate more teams to: above its
    // target it stays so, explained (review finding 11; nobody is expelled).
    if (plan.targetSize && plan.sizeAfter > plan.targetSize && (children.get(plan.sourceId) ?? []).length === 0) {
      notices.push({ code: "ABOVE_TARGET", params: { division: plan.name, size: plan.sizeAfter, target: plan.targetSize } });
    }
    const info = finalCounts.get(plan.sourceId)!;
    if (info.count < info.nominal) {
      notices.push({ code: "RELEGATION_REDUCED", params: { division: plan.name, nominal: info.nominal, count: info.count } });
    }
    if (info.capped && info.max !== undefined) {
      notices.push({ code: "RELEGATION_CAPPED", params: { division: plan.name, max: info.max, size: plan.sizeAfter } });
    }
    if (plan.externalIn > 0) notices.push({ code: "EXTERNAL_IN", params: { division: plan.name, count: plan.externalIn } });
  }
  for (const d of divisions) {
    for (const row of d.standings) {
      if (!row.withdrawn) continue;
      const m = moves.find((x) => x.id === row.teamId);
      const team = m?.name ?? row.teamId;
      if (row.withdrawnBeforeStart) notices.push({ code: "WITHDRAWN_BEFORE_START", params: { team, division: d.name } });
      if (m?.movement === "RELEGATED") {
        notices.push({ code: "WITHDRAWN_RELEGATED", params: { team, division: d.name, target: byId.get(m.toDivisionId!)!.name } });
      } else if (m?.movement === "LEAVES_DOWN") {
        notices.push({ code: "WITHDRAWN_LEAVES", params: { team, division: d.name } });
      }
    }
  }

  // A team relegated into a division where a team of its club plays: the
  // regulations differ (the lower team is relegated with it, or both may play
  // there); the director decides (a placement). Promotions never reach here:
  // the loop above passed those places on.
  for (const plan of plans) {
    const byClub = new Map<string, RolloverTeamPlan[]>();
    for (const t of plan.teams) {
      if (t.leagueClubId) byClub.set(t.leagueClubId, [...(byClub.get(t.leagueClubId) ?? []), t]);
    }
    for (const teams of byClub.values()) {
      if (teams.length < 2) continue;
      const moved = teams.find((t) => t.movement === "RELEGATED");
      if (!moved) continue;
      const other = teams.find((t) => t !== moved)!;
      refusals.push({
        code: "CLUB_TEAMS_SAME_DIVISION",
        params: { division: plan.name, team: moved.name, other: other.name },
        divisionId: plan.sourceId,
      });
    }
  }
  // Two teams of a club that swap levels (team I relegated into team II's
  // division while team II comes up into team I's): allowed, noted so the club
  // can renumber them.
  for (const up of moves.filter((m) => m.movement === "PROMOTED" && m.leagueClubId)) {
    const down = moves.find(
      (m) =>
        m.movement === "RELEGATED" &&
        m.leagueClubId === up.leagueClubId &&
        m.fromDivisionId === up.toDivisionId &&
        m.toDivisionId === up.fromDivisionId,
    );
    if (down) {
      notices.push({
        code: "CLUB_TEAMS_SWAP",
        params: { up: up.name, down: down.name, upper: byId.get(up.toDivisionId!)!.name, lower: byId.get(up.fromDivisionId)!.name },
      });
    }
  }

  // Teams relegated beyond the nominal places (a target size), bottom first.
  const extraRelegations: RolloverExtraRelegation[] = [];
  for (const d of divisions) {
    const table = tables.get(d.id)!;
    const positional = d.standings
      .filter((r) => !r.withdrawn && !forced.has(r.teamId) && table.relegated.has(r.teamId))
      .sort((a, b) => b.rank - a.rank);
    const nominalLeft = Math.max(0, finalCounts.get(d.id)!.nominal - d.standings.filter((r) => forced.has(r.teamId)).length);
    for (const row of positional.slice(nominalLeft)) {
      extraRelegations.push({
        divisionId: d.id,
        division: d.name,
        teamId: row.teamId,
        team: d.teams.find((t) => t.id === row.teamId)?.name ?? row.teamId,
        rank: row.rank,
        targetSize: d.targetSize ?? 0,
      });
    }
  }

  return {
    divisions: plans,
    leaving: moves.filter((m) => m.toDivisionId === null),
    refusals: dedupeRefusals(refusals).filter((r) => !(r.teamId && placed.has(r.teamId) && r.code.startsWith("RELEGATION_TARGET"))),
    substitutions,
    reprieves,
    notices,
    extraRelegations,
    playoffDivisions,
  };
}

function sameMap<V>(a: ReadonlyMap<string, V>, b: ReadonlyMap<string, V>, eq: (x: V, y: V) => boolean): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    const w = b.get(k);
    if (w === undefined || !eq(v, w)) return false;
  }
  return true;
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((x) => b.has(x));
}

function dedupeRefusals(list: readonly RolloverRefusal[]): RolloverRefusal[] {
  const seen = new Set<string>();
  return list.filter((r) => {
    const key = `${r.code}:${r.divisionId ?? ""}:${r.teamId ?? ""}:${JSON.stringify(r.params)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The director's order of tied teams (a Stichkampf, the lot): within each
 * shared rank of the table the listed teams come first, in the list's order,
 * each on a rank of its own; the unlisted ones of the group keep sharing the
 * rank after them. A team not of the division: TIE_DECISION_INVALID.
 */
function applyTieDecision(
  d: RolloverDivisionInput,
  order: readonly string[] | undefined,
  refusals: RolloverRefusal[],
  notices: RolloverNotice[],
): RolloverDivisionInput {
  if (!order || order.length === 0) return d;
  const inTable = new Set(d.standings.map((r) => r.teamId));
  const unknown = order.filter((id) => !inTable.has(id));
  if (unknown.length > 0 || new Set(order).size !== order.length) {
    refusals.push({ code: "TIE_DECISION_INVALID", params: { division: d.name }, divisionId: d.id });
    return d;
  }
  const pos = new Map(order.map((id, i) => [id, i]));
  const standings: RolloverStandingsRow[] = [];
  const decided: string[] = [];
  let start = 0;
  while (start < d.standings.length) {
    let end = start;
    while (end + 1 < d.standings.length && d.standings[end + 1].rank === d.standings[start].rank) end++;
    const group = d.standings.slice(start, end + 1);
    const listed = group.filter((r) => pos.has(r.teamId)).sort((a, b) => pos.get(a.teamId)! - pos.get(b.teamId)!);
    if (group.length > 1 && listed.length > 0) {
      const rest = group.filter((r) => !pos.has(r.teamId));
      const rank = group[0].rank;
      listed.forEach((r, i) => standings.push({ ...r, rank: rank + i }));
      rest.forEach((r) => standings.push({ ...r, rank: rank + listed.length }));
      decided.push(...listed.map((r) => d.teams.find((t) => t.id === r.teamId)?.name ?? r.teamId));
    } else {
      standings.push(...group);
    }
    start = end + 1;
  }
  if (decided.length > 0) notices.push({ code: "TIE_DECIDED", params: { division: d.name, teams: decided.join(", ") } });
  return { ...d, standings };
}

/** The director's placements over the proposal; invalid ones refused. */
function applyPlacements(
  proposal: readonly RolloverTeamPlan[],
  placements: readonly RolloverPlacementInput[],
  byId: ReadonlyMap<string, RolloverDivisionInput>,
  refusals: RolloverRefusal[],
  notices: RolloverNotice[],
): RolloverTeamPlan[] {
  const moves = proposal.map((m) => ({ ...m }));
  const seen = new Set<string>();
  for (const p of placements) {
    const m = moves.find((x) => x.id === p.teamId);
    if (!m || seen.has(p.teamId) || (p.divisionId !== null && !byId.has(p.divisionId))) {
      refusals.push({ code: "PLACEMENT_INVALID", params: { team: m?.name ?? p.teamId }, teamId: p.teamId });
      continue;
    }
    seen.add(p.teamId);
    // A target still to choose shows the team "staying": a placement settles it.
    if (p.divisionId === m.toDivisionId && m.movement !== "STAYS") continue;
    if (p.divisionId === m.toDivisionId && m.movement === "STAYS" && m.fromDivisionId === p.divisionId) continue;
    m.proposedDivisionId = m.toDivisionId;
    m.proposedMovement = m.movement;
    m.toDivisionId = p.divisionId;
    m.movement = p.divisionId === null ? "NOT_ENTERED" : "PLACED";
    const from = byId.get(m.fromDivisionId)?.name ?? "";
    if (p.divisionId === null) notices.push({ code: "NOT_ENTERED", params: { team: m.name, division: from } });
    else notices.push({ code: "PLACED", params: { team: m.name, division: from, target: byId.get(p.divisionId)!.name } });
  }
  return moves;
}

/**
 * How many of each division's active teams go down (withdrawn teams come on
 * top, § 11 (3)), top division first — see the header. `reductions`: the
 * § 11 (4) S. 2 reductions of a fixed count (a target size counts the place
 * left free by itself).
 */
function relegationCounts(
  divisions: readonly RolloverDivisionInput[],
  tables: ReadonlyMap<string, DivisionTable>,
  moves: readonly RolloverTeamPlan[],
  reductions: ReadonlyMap<string, number>,
  externalIn: ReadonlyMap<string, number>,
  children: ReadonlyMap<string, readonly RolloverDivisionInput[]>,
): Map<string, CountInfo> {
  const out = new Map<string, CountInfo>();
  for (const d of divisions) {
    const nominal = slots(d.relegationSlots);
    const max = Number.isInteger(d.relegationMax) && (d.relegationMax as number) >= 0 ? (d.relegationMax as number) : undefined;
    if (!tables.get(d.id)!.zonesApply) {
      out.set(d.id, { nominal, count: 0, capped: false });
      continue;
    }
    const active = d.standings.filter((r) => !r.withdrawn).length;
    const leavingUp = moves.filter((m) => m.fromDivisionId === d.id && (m.movement === "PROMOTED" || m.movement === "LEAVES_UP")).length;
    const available = Math.max(0, active - leavingUp);
    const ceiling = max ?? Infinity;
    let count: number;
    let capped = false;
    if (d.targetSize && d.targetSize > 0) {
      const promotedIn = moves.filter((m) => m.toDivisionId === d.id && m.movement === "PROMOTED").length;
      const relegatedIn = moves.filter((m) => m.toDivisionId === d.id && m.movement === "RELEGATED" && !m.withdrawn).length;
      const before = available + promotedIn + relegatedIn + (externalIn.get(d.id) ?? 0);
      const raw = before - d.targetSize;
      // The bottom division expels nobody beyond its places (review finding 11).
      const bottom = (children.get(d.id) ?? []).length === 0;
      const limit = bottom ? Math.min(ceiling, nominal) : ceiling;
      count = Math.max(0, Math.min(raw, limit));
      capped = !bottom && raw > limit;
    } else {
      const beforeStart = d.standings.filter((r) => r.withdrawn && r.withdrawnBeforeStart).length;
      count = Math.max(0, Math.min(nominal - (reductions.get(d.id) ?? 0) - beforeStart, ceiling));
    }
    out.set(d.id, { nominal, count: Math.min(count, available), capped, ...(max !== undefined ? { max } : {}) });
  }
  return out;
}

function buildTables(
  divisions: readonly RolloverDivisionInput[],
  playoffs: ReadonlyMap<string, ReadonlyMap<string, PlayoffOutcome>>,
  counts: ReadonlyMap<string, CountInfo>,
  forced: ReadonlySet<string>,
): Map<string, DivisionTable> {
  return new Map(divisions.map((d) => [d.id, readTable(d, playoffs.get(d.id), counts.get(d.id)!.count, forced)]));
}

type PlayoffOutcome = "WON" | "LOST";

/**
 * The play-off places of a division decided by its play-off division: team
 * id → WON / LOST. Refusals for places nothing decides; a notice per decided
 * place.
 */
function playoffOutcomes(
  d: RolloverDivisionInput,
  playoff: RolloverDivisionInput | undefined,
): { outcomes: Map<string, PlayoffOutcome>; refusals: RolloverRefusal[]; notices: RolloverNotice[] } {
  const outcomes = new Map<string, PlayoffOutcome>();
  const refusals: RolloverRefusal[] = [];
  const notices: RolloverNotice[] = [];
  if (!hasLeagueTableZones(d.type) || (!d.promotionPlayoff && !d.relegationPlayoff)) return { outcomes, refusals, notices };
  const marks = divisionZones(d.standings, d);
  const places = d.standings.filter((row, i) => marks[i]?.playoff && !marks[i]?.undecided && !row.withdrawn);
  if (places.length === 0) return { outcomes, refusals, notices };
  const teamName = (id: string) => d.teams.find((t) => t.id === id)?.name ?? id;
  const undecided = (team: string, reason: "NONE" | "NOT_FINISHED" | "NOT_IN_PLAYOFF" | "NO_RESULT") =>
    refusals.push({
      code: "PLAYOFF_UNDECIDED",
      params: { division: d.name, team, playoff: playoff?.name ?? "", reason },
      divisionId: d.id,
    });
  if (!playoff) {
    for (const row of places) undecided(teamName(row.teamId), "NONE");
    return { outcomes, refusals, notices };
  }
  if (playoff.status !== "COMPLETED" || playoff.finalTableProblem) {
    for (const row of places) undecided(teamName(row.teamId), "NOT_FINISHED");
    return { outcomes, refusals, notices };
  }
  const winners = playoffWinners(playoff);
  for (const row of places) {
    const team = d.teams.find((t) => t.id === row.teamId);
    const there = team ? findPlayoffTeam(team, playoff.teams) : undefined;
    if (!team || !there) {
      undecided(teamName(row.teamId), "NOT_IN_PLAYOFF");
      continue;
    }
    if (winners === null) {
      undecided(team.name, "NO_RESULT");
      continue;
    }
    const outcome: PlayoffOutcome = winners.has(there.id) ? "WON" : "LOST";
    outcomes.set(team.id, outcome);
    notices.push({ code: "PLAYOFF_DECIDED", params: { division: d.name, team: team.name, playoff: playoff.name, outcome } });
  }
  return { outcomes, refusals, notices };
}

/**
 * The winners of a play-off division: its decided promotion places when its
 * table has some, else its single rank 1; null when the table does not
 * decide (no rows, or a shared rank 1 / a shared promotion border).
 */
function playoffWinners(playoff: RolloverDivisionInput): Set<string> | null {
  const rows = playoff.standings.filter((r) => !r.withdrawn);
  if (rows.length === 0) return null;
  if (hasLeagueTableZones(playoff.type) && (playoff.promotionSlots ?? 0) > 0) {
    const marks = divisionZones(playoff.standings, { promotionSlots: playoff.promotionSlots, relegationSlots: 0 });
    if (marks.some((m) => m.undecided)) return null;
    return new Set(playoff.standings.filter((_, i) => marks[i].zone === "PROMOTION").map((r) => r.teamId));
  }
  const first = rows.filter((r) => r.rank === 1);
  return first.length === 1 ? new Set([first[0].teamId]) : null;
}

/** The team of the play-off division that is `team`: the same club and number, else the same name. */
function findPlayoffTeam(team: RolloverTeamInput, candidates: readonly RolloverTeamInput[]): RolloverTeamInput | undefined {
  if (team.leagueClubId && team.clubTeamNumber !== null) {
    const byClub = candidates.find((c) => c.leagueClubId === team.leagueClubId && c.clubTeamNumber === team.clubTeamNumber);
    if (byClub) return byClub;
  }
  const norm = (s: string) => s.trim().toLocaleLowerCase("de");
  return candidates.find((c) => norm(c.name) === norm(team.name));
}

interface DivisionTable {
  zonesApply: boolean;
  /** Teams relegated by the table: withdrawn teams, the decided relegation places, the lost relegation play-offs. */
  relegated: Set<string>;
  /** Team id → its rank and mark. */
  marks: Map<string, { rank: number; mark: ZoneMark | undefined }>;
  /** Active teams outside the relegation zone, in table order: who may come up. */
  candidates: { teamId: string; rank: number; undecided: boolean }[];
  /** How many places the table promotes (decided promotion marks). */
  promotionPlaces: number;
  undecidedRanks: number[];
}

/**
 * The table's zones with `count` teams going down: the withdrawn teams on
 * top (§ 11 (3)), the teams that waived a reprieve (`forced`, § 11 (4) S. 3)
 * among the count, the rest from the bottom of the active teams.
 */
function readTable(
  d: RolloverDivisionInput,
  playoff: ReadonlyMap<string, PlayoffOutcome> = new Map(),
  count: number,
  forced: ReadonlySet<string>,
): DivisionTable {
  const zonesApply = hasLeagueTableZones(d.type);
  const forcedHere = d.standings.filter((r) => !r.withdrawn && forced.has(r.teamId)).length;
  const rows = d.standings.map((r) => (forced.has(r.teamId) ? { ...r, withdrawn: true } : r));
  const marks = zonesApply ? divisionZones(rows, { ...d, relegationSlots: Math.max(0, count - forcedHere) }) : [];
  const byTeam = new Map(d.standings.map((row, i) => [row.teamId, { rank: row.rank, mark: marks[i] as ZoneMark | undefined }]));
  const candidates: DivisionTable["candidates"] = [];
  const relegated = new Set<string>();
  let promotionPlaces = 0;
  const undecided = new Set<number>();
  rows.forEach((row, i) => {
    const mark = marks[i];
    if (mark?.undecided && !row.withdrawn) undecided.add(row.rank);
    if (!zonesApply) return;
    // Withdrawn (and reprieve-waiving) teams go down whatever the places.
    if (row.withdrawn) {
      relegated.add(row.teamId);
      return;
    }
    // A play-off place: its play-off decides (no result: it stays, refused).
    const outcome = mark?.playoff && !mark.undecided ? playoff.get(row.teamId) : undefined;
    const relegation = mark?.zone === "RELEGATION" && !mark.undecided && (!mark.playoff || outcome === "LOST");
    if (relegation) {
      relegated.add(row.teamId);
      return;
    }
    const promotion = mark?.zone === "PROMOTION" && !mark.undecided && (!mark.playoff || outcome === "WON");
    if (promotion) promotionPlaces++;
    candidates.push({ teamId: row.teamId, rank: row.rank, undecided: mark?.undecided ?? false });
  });
  return {
    zonesApply,
    relegated,
    marks: byTeam,
    candidates,
    promotionPlaces,
    undecidedRanks: [...undecided].sort((a, b) => a - b),
  };
}

interface MoveContext {
  divisions: readonly RolloverDivisionInput[];
  parentOf: (d: RolloverDivisionInput) => string | null;
  children: ReadonlyMap<string, RolloverDivisionInput[]>;
  byId: ReadonlyMap<string, RolloverDivisionInput>;
  input: RolloverInput;
  declined: ReadonlySet<string>;
  reprieveDeclined: ReadonlySet<string>;
  placed: ReadonlySet<string>;
}

interface Slot {
  teamId: string;
  reason: RolloverSubstitution["reason"];
  passedOver: string[];
  reprieves: RolloverReprieve[];
  substituteId: string | null;
}

/** The tied teams of a rank, as a decision's choices. */
function tiedChoices(d: RolloverDivisionInput, rank: number): { id: string; name: string }[] {
  return d.standings
    .filter((r) => r.rank === rank && !r.withdrawn)
    .map((r) => ({ id: r.teamId, name: d.teams.find((t) => t.id === r.teamId)?.name ?? r.teamId }));
}

function computeMoves(
  ctx: MoveContext,
  tables: ReadonlyMap<string, DivisionTable>,
  clubBlocked: ReadonlyMap<string, string>,
  counts: ReadonlyMap<string, CountInfo>,
  prevReductions: ReadonlyMap<string, number>,
): {
  moves: RolloverTeamPlan[];
  substitutions: RolloverSubstitution[];
  reprieves: RolloverReprieve[];
  refusals: RolloverRefusal[];
  reductions: Map<string, number>;
  forced: Set<string>;
} {
  const { divisions, parentOf, children, byId, input, declined, reprieveDeclined, placed } = ctx;
  const moves: RolloverTeamPlan[] = [];
  const substitutions: RolloverSubstitution[] = [];
  const reprieves: RolloverReprieve[] = [];
  const refusals: RolloverRefusal[] = [];
  const reductions = new Map<string, number>();
  const forced = new Set<string>();

  // § 11 (4) S. 2: the teams a reduction of the division above keeps up, best
  // first — its relegation zone before any reduction (the count plus the
  // reductions of the last pass), the teams that waived a reprieve included,
  // so every pass walks the same sequence.
  const queues = new Map<string, { teamId: string; team: string }[]>();
  const spareQueue = (parentId: string) => {
    let q = queues.get(parentId);
    if (!q) {
      const p = byId.get(parentId)!;
      const zone = (counts.get(parentId)?.count ?? 0) + (prevReductions.get(parentId) ?? 0);
      const active = p.standings.filter((r) => !r.withdrawn);
      q = (zone > 0 ? active.slice(-zone) : []).map((r) => ({ teamId: r.teamId, team: p.teams.find((t) => t.id === r.teamId)?.name ?? r.teamId }));
      queues.set(parentId, q);
    }
    return q;
  };

  for (const d of divisions) {
    const table = tables.get(d.id)!;
    const teamById = new Map(d.teams.map((t) => [t.id, t]));
    const nameOf = (id: string) => teamById.get(id)?.name ?? id;
    const up = parentOf(d);
    const blockedReason = (teamId: string): "CLUB_TEAM" | "JOINT_TEAM" | null => {
      if (clubBlocked.has(teamId)) return "CLUB_TEAM";
      if (teamById.get(teamId)?.secondLeagueClubId && d.jointTeamsPromote !== true) return "JOINT_TEAM";
      return null;
    };
    const reasonOf = (teamId: string): Slot["reason"] | null => (declined.has(teamId) ? "DECLINED" : blockedReason(teamId));

    // Who comes up: the promotion places' teams that neither declined nor are
    // blocked; each place given up opens a slot the next eligible team below
    // the zone fills (the Nachrücker) — or, when a Nachrücker declines too,
    // a reduction of the division above closes (§ 11 (4)).
    const promoted = new Set<string>();
    const slotsList: Slot[] = [];
    const open: Slot[] = [];
    for (let pos = 0; pos < table.candidates.length; pos++) {
      const c = table.candidates[pos];
      const inZone = pos < table.promotionPlaces;
      if (!inZone && open.length === 0) break;
      const reason = reasonOf(c.teamId);
      if (inZone) {
        if (reason) {
          const slot: Slot = { teamId: c.teamId, reason, passedOver: [], reprieves: [], substituteId: null };
          slotsList.push(slot);
          open.push(slot);
          continue;
        }
        if (c.undecided) break;
        promoted.add(c.teamId);
        continue;
      }
      const slot = open[0];
      if (reason === "CLUB_TEAM" || reason === "JOINT_TEAM") {
        slot.passedOver.push(nameOf(c.teamId));
        continue;
      }
      if (reason === "DECLINED") {
        slot.passedOver.push(nameOf(c.teamId));
        // S. 2: the Nachrücker declines too — the division above relegates one fewer.
        const q = up ? spareQueue(up) : [];
        const spare = q.shift() ?? null;
        const reprieve: RolloverReprieve = {
          divisionId: up,
          division: up ? byId.get(up)!.name : null,
          teamId: spare?.teamId ?? null,
          team: spare?.team ?? null,
          declined: spare !== null && reprieveDeclined.has(spare.teamId),
          byTeamId: c.teamId,
          byTeam: nameOf(c.teamId),
          fromDivisionId: d.id,
          fromDivision: d.name,
        };
        slot.reprieves.push(reprieve);
        reprieves.push(reprieve);
        if (reprieve.declined) {
          // S. 3: "dieser" waives staying — it goes down, the next Nachrücker comes up.
          forced.add(spare!.teamId);
          continue;
        }
        if (up) reductions.set(up, (reductions.get(up) ?? 0) + 1);
        open.shift();
        continue;
      }
      if (c.undecided) break;
      // A substitute must be ranked alone: a rank it shares with the next
      // eligible team does not tell which of the two comes up.
      const next = table.candidates.slice(pos + 1).find((o) => !reasonOf(o.teamId));
      if (next && next.rank === c.rank) {
        refusals.push({ code: "ZONE_UNDECIDED", params: { division: d.name, rank: c.rank }, divisionId: d.id, choices: tiedChoices(d, c.rank) });
        break;
      }
      promoted.add(c.teamId);
      slot.substituteId = c.teamId;
      open.shift();
    }
    for (const s of slotsList) {
      const blockedBy = s.reason === "CLUB_TEAM" ? clubBlocked.get(s.teamId) : undefined;
      substitutions.push({
        divisionId: d.id,
        division: d.name,
        teamId: s.teamId,
        team: nameOf(s.teamId),
        reason: s.reason,
        ...(blockedBy ? { other: blockedBy, target: up ? byId.get(up)!.name : "" } : {}),
        ...(s.passedOver.length > 0 ? { passedOver: s.passedOver } : {}),
        ...(s.reprieves.length > 0 ? { reprieves: s.reprieves } : {}),
        substituteId: s.substituteId,
        substitute: s.substituteId ? nameOf(s.substituteId) : null,
      });
    }

    const withdrawn = new Set(d.standings.filter((r) => r.withdrawn).map((r) => r.teamId));
    for (const team of d.teams) {
      const entry = table.marks.get(team.id);
      const rank = entry?.rank ?? null;
      const base = { ...team, fromDivisionId: d.id, rank, ...(withdrawn.has(team.id) ? { withdrawn: true } : {}) };
      if (promoted.has(team.id)) {
        moves.push({ ...base, movement: up ? "PROMOTED" : "LEAVES_UP", toDivisionId: up });
      } else if (!table.relegated.has(team.id)) {
        moves.push({ ...base, movement: "STAYS", toDivisionId: d.id });
      } else {
        const below = sortChildren(children.get(d.id));
        if (below.length === 0) {
          moves.push({ ...base, movement: "LEAVES_DOWN", toDivisionId: null });
        } else if (below.length === 1) {
          moves.push({ ...base, movement: "RELEGATED", toDivisionId: below[0].id });
        } else {
          const chosen = input.relegationTargets?.[team.id];
          if (!chosen && !placed.has(team.id)) {
            refusals.push({
              code: "RELEGATION_TARGET_NEEDED",
              params: { division: d.name, team: team.name, choices: below.map((c) => c.name).join(", ") },
              divisionId: d.id,
              teamId: team.id,
              choices: below.map((c) => ({ id: c.id, name: c.name })),
            });
          } else if (chosen && !below.some((c) => c.id === chosen)) {
            refusals.push({
              code: "RELEGATION_TARGET_INVALID",
              params: { division: d.name, team: team.name, target: byId.get(chosen)?.name ?? chosen },
              divisionId: d.id,
              teamId: team.id,
              choices: below.map((c) => ({ id: c.id, name: c.name })),
            });
          }
          const target = chosen && below.some((c) => c.id === chosen) ? chosen : null;
          // Unresolved: shown in its own division until the target is chosen.
          moves.push({ ...base, movement: target ? "RELEGATED" : "STAYS", toDivisionId: target ?? d.id });
        }
      }
    }
    for (const rank of table.undecidedRanks) {
      refusals.push({ code: "ZONE_UNDECIDED", params: { division: d.name, rank }, divisionId: d.id, choices: tiedChoices(d, rank) });
    }
  }
  return { moves, substitutions, reprieves, refusals, reductions, forced };
}

/**
 * Promoted teams that would play next season beside a team of their club in
 * the division they come up to → the name of that team. Of two teams of a
 * club promoted into one division, the lower one (higher club number) yields.
 */
function promotionClubConflicts(moves: readonly RolloverTeamPlan[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of moves) {
    if (m.movement !== "PROMOTED" || !m.leagueClubId) continue;
    const others = moves.filter((o) => o !== m && o.leagueClubId === m.leagueClubId && o.toDivisionId === m.toDivisionId);
    for (const o of others) {
      if (o.movement === "PROMOTED" && (o.clubTeamNumber ?? Infinity) > (m.clubTeamNumber ?? Infinity)) continue;
      if (o.movement === "PROMOTED" && o.clubTeamNumber === m.clubTeamNumber && o.id > m.id) continue;
      out.set(m.id, o.name);
      break;
    }
  }
  return out;
}

function sortChildren(list: readonly RolloverDivisionInput[] | undefined): RolloverDivisionInput[] {
  return [...(list ?? [])].sort(compareDivisions);
}
