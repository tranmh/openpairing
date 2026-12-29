import type {
  Stage,
  StagePairingSystem,
  StageStatus,
  TiebreakType,
  Tournament,
} from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import type { calculateStandings } from "@/lib/tiebreak/calculator";
import type { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { loadStageContext, loadStageGroups } from "./active-stage";
import { getStageEngine } from "./registry";
import { slotEntrantId } from "./slot-entrant";
import { resolveStageScope } from "./stage-scope";
import { isBracketSystem, entrantKind, isSystem } from "@/lib/tournament-types";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import type { EntrantKind } from "./transition";
import type { StageExecutor } from "./types";
import { compareWamGroupNames } from "@/lib/wam/group-order";

/**
 * Per-stage standings for the read surfaces — `GET /standings?stageId=`, the
 * public standings tabs and the kiosk (docs/plans/multi-stage-pipeline.md
 * §API surface).
 *
 * Three payload variants, because a pipeline genuinely has three kinds of table
 * and flattening them into one would lose information every one of them needs:
 *
 * - `"score"` — Swiss / round-robin, individual or team. The payload is the
 *   EXISTING calculator output (`rows` + `tiebreakColumns` + …), just computed with
 *   a `StandingsScope`, so every existing consumer of the standings shape keeps
 *   working and no table component has to be re-implemented. That is also why this
 *   path does not go through `StageEngine.rankStage`, which drops names, ratings
 *   and the rating-change preview on the way to its leaner ranking shape.
 * - `"grouped"` — a grouped round-robin stage: one independent calculator output
 *   per `StageGroup`; and a WAM stage: one WAM group table per `Player.group`
 *   label (`groupId` = the label, `index` by sorted label). A single table across groups would be meaningless (the
 *   groups never played each other) and "rank 1" has to mean "rank 1 of this group".
 * - `"bracket"` — knockout / team knockout / placement. There is no score column
 *   at all: the RANK is the result, so the payload is the engine's ranking plus a
 *   name, and mid-bracket it carries the shared ranks (elimination depth, or the
 *   place range a placement entrant is still competing in) exactly as the engine
 *   reports them.
 *
 * `upToRound` is clamped to the stage's own rounds: asking a knockout stage for
 * "standings after round 3" when round 3 belongs to the qualifier must not fold the
 * qualifier's games into the bracket's table (round numbering is continuous across
 * stages).
 */

export interface StageStandingsMeta {
  stageId: string;
  stageIndex: number;
  stageName: string;
  pairingSystem: StagePairingSystem;
  stageStatus: StageStatus;
  isPlayoff: boolean;
  kind: EntrantKind;
}

export interface BracketStandingsRow {
  rank: number;
  entrantId: string;
  playerId?: string;
  teamId?: string;
  name: string;
}

export type StageStandingsPayload =
  | { variant: "score"; standings: Awaited<ReturnType<typeof calculateStandings>> }
  | {
      variant: "score";
      standings: Awaited<ReturnType<typeof calculateTeamStandings>>;
    }
  | {
      variant: "grouped";
      groups: Array<{
        groupId: string;
        index: number;
        label: string;
        standings:
          | Awaited<ReturnType<typeof calculateStandings>>
          | Awaited<ReturnType<typeof calculateTeamStandings>>;
      }>;
    }
  | {
      variant: "bracket";
      /** True once the bracket is decided; before that the ranks are provisional. */
      decided: boolean;
      rows: BracketStandingsRow[];
      tiebreakColumns: { type: TiebreakType; abbreviation: string }[];
    };

export type StageStandings = StageStandingsMeta & StageStandingsPayload;

/** Largest round of the stage that is ≤ `upToRound` (or the stage's last). */
function clampRound(
  stageRoundNumbers: number[],
  upToRound: number | undefined,
): number | undefined {
  if (stageRoundNumbers.length === 0) return upToRound;
  const eligible =
    upToRound === undefined
      ? stageRoundNumbers
      : stageRoundNumbers.filter((n) => n <= upToRound);
  if (eligible.length === 0) return stageRoundNumbers[0];
  return eligible[eligible.length - 1];
}

export async function loadStageStandings(
  tournament: Tournament,
  stage: Stage,
  /**
   * `publicView`: the public standings page (team leagues, Phase 6 item 7) —
   * a bracket stage's ranking and "decided" give a team match whose captain
   * report the division holds back no winner yet (`StageContext.publicView`).
   */
  options: { upToRound?: number; client?: StageExecutor; publicView?: boolean } = {},
): Promise<StageStandings> {
  const client = options.client ?? defaultDb;
  const kind = entrantKind(stage.pairingSystem);
  const meta: StageStandingsMeta = {
    stageId: stage.id,
    stageIndex: stage.index,
    stageName: stage.name,
    pairingSystem: stage.pairingSystem,
    stageStatus: stage.status,
    isPlayoff: stage.isPlayoff,
    kind,
  };

  if (isBracketSystem(stage.pairingSystem)) {
    const loaded = await loadStageContext(tournament, stage, client);
    const ctx = options.publicView ? { ...loaded, publicView: true } : loaded;
    const engine = getStageEngine(stage.pairingSystem);
    const [ranking, decided] = await Promise.all([
      engine.rankStage(ctx),
      engine.isComplete(ctx),
    ]);
    const names = await loadEntrantNames(tournament.id, kind, client);
    return {
      ...meta,
      variant: "bracket",
      decided,
      tiebreakColumns: [],
      rows: ranking.map((entry) => {
        const entrantId = slotEntrantId(entry, kind) ?? "";
        return {
          rank: entry.rank,
          entrantId,
          ...(kind === "team" ? { teamId: entrantId } : { playerId: entrantId }),
          name: names[entrantId] ?? entrantId,
        };
      }),
    };
  }

  const roundNumbers = (
    await client.round.findMany({
      where: { tournamentId: tournament.id, stageId: stage.id },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true, status: true },
    })
  )
    .filter((round) => round.status === "COMPLETED")
    .map((round) => round.roundNumber);
  const upToRound = clampRound(roundNumbers, options.upToRound);

  // A WAM stage (stage 0 of a WAM tournament, A9): its groups are the
  // `Player.group` labels, ranked by the WAM group calculator — the same tables
  // the classic WAM standings show (A13), never one score table across groups.
  if (isSystem(stage.pairingSystem, "WAM")) {
    const { groups } = await calculateWamStandings(tournament.id, { upToRound });
    const sorted = [...groups].sort((a, b) => compareWamGroupNames(a.groupName, b.groupName));
    return {
      ...meta,
      variant: "grouped",
      groups: sorted.map((group, index) => ({
        groupId: group.groupName,
        index,
        label: group.groupName,
        standings: group.standings,
      })),
    };
  }

  const groups = await loadStageGroups(stage.id, client);
  const slots = await client.stageSlot.findMany({
    where: { stageId: stage.id },
    orderBy: { seed: "asc" },
    select: { playerId: true, teamId: true, groupId: true },
  });

  // The stage-scope rule (./stage-scope.ts), as `engines/score-stage.ts` applies
  // it — including the decision NOT to scope stage 0: its rounds are the
  // tournament's first rounds and its roster is the whole field, so an unscoped
  // call keeps every single-stage tournament on the identical query path it had
  // before the pipeline existed — players who joined after the implicit stage's
  // slots were materialized included.
  const resolved = resolveStageScope(stage, slots, groups, {
    kind,
    // Difference to verify (entropy round 2): an empty roster of a later stage
    // ranks the stage's rounds with EVERY entrant (`{ stageId }`), where the
    // engine throws EMPTY_ROSTER.
    onEmptyRoster: "stageOnly",
    groups: "perGroup",
    // Difference to verify (entropy round 2): a grouped stage whose groups are all
    // empty answers the `grouped` variant with no group (no table), where the
    // engine throws EMPTY_ROSTER and the public page falls back to one table.
    onAllGroupsEmpty: "none",
  });

  if (resolved.variant === "grouped") {
    const perGroup = [];
    for (const { group, scope } of resolved.groups) {
      perGroup.push({
        groupId: group.id,
        index: group.index,
        label: group.label,
        standings: await loadScoreStandings(tournament.id, kind === "team", upToRound, scope),
      });
    }
    return { ...meta, variant: "grouped", groups: perGroup };
  }

  const scope = resolved.scope;
  if (kind === "team") {
    return {
      ...meta,
      variant: "score",
      standings: await loadScoreStandings(tournament.id, true, upToRound, scope),
    };
  }
  return {
    ...meta,
    variant: "score",
    standings: await loadScoreStandings(tournament.id, false, upToRound, scope),
  };
}

/**
 * Display names for every entrant of the tournament, bounded by the ≤500-entrant
 * design cap. Includes withdrawn players on purpose — a withdrawn entrant still
 * appears in every stage table it played in, and an unnamed row is the least
 * helpful possible rendering of "why is this person not in the bracket".
 */
export async function loadEntrantNames(
  tournamentId: string,
  kind: EntrantKind,
  client: StageExecutor = defaultDb,
): Promise<Record<string, string>> {
  if (kind === "team") {
    const teams = await client.team.findMany({
      where: { tournamentId },
      select: { id: true, name: true },
    });
    return Object.fromEntries(teams.map((team) => [team.id, team.name]));
  }
  const players = await client.player.findMany({
    where: { tournamentId },
    select: { id: true, name: true },
  });
  return Object.fromEntries(players.map((player) => [player.id, player.name]));
}
