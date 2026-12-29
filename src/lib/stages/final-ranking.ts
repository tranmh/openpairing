import type {
  StagePairingSystem,
  StageStatus,
  TiebreakType,
  Tournament,
} from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { loadStageContext } from "./active-stage";
import { getStageEngine } from "./registry";
import type { EntrantKind } from "./transition";
import { entrantKind } from "@/lib/tournament-types";
import { slotEntrantId, slotEntrantIds } from "./slot-entrant";
import {
  StageError,
  isStageError,
  type StageExecutor,
  type StageRanking,
  type StageRankingEntry,
} from "./types";

/**
 * Combined final ranking across a whole stage pipeline — the "Endstand"
 * (docs/plans/multi-stage-pipeline.md §Final combined ranking).
 *
 * The rule the plan states in one sentence ("terminal stage decides top places;
 * players cut earlier rank below all advancers, ordered by standing in their exit
 * stage, later exit ranks higher") needs three decisions spelled out, because
 * each has a wrong answer that looks plausible:
 *
 * 1. **Segments, not one big sort.** An entrant's place is decided FIRST by how
 *    far it got: everybody whose pipeline ended at stage *n* ranks below everybody
 *    who reached stage *n+1*, whatever their scores were. Scores are never
 *    compared across stages — a 5/5 qualifier who lost their quarter-final
 *    finishes behind a 2.5/5 qualifier who reached the semi-final, and that is the
 *    whole point of playing a knockout. The segments are walked highest-index
 *    first and the terminal stage's segment therefore holds places 1..m.
 *
 * 2. **Cross-group elimination order** (a grouped round-robin qualifier). Group A's
 *    third and group B's third are ranked by exactly one comparator, applied in
 *    this order:
 *
 *      a. rank in the exit stage ASC — for a grouped stage that is the rank
 *         *inside the group*, so all the groups' thirds compete with each other,
 *         never with a group's second. This is the only ordering that survives
 *         uneven groups.
 *      b. the playoff tiebreak of rule 3 below,
 *      c. score DESC (match points for team stages),
 *      d. the configured tiebreak chain, value DESC, element by element,
 *      e. `StageGroup.index` ASC — an arbitrary but STABLE last resort,
 *      f. entrant id ASC — absolute determinism, so the same data always produces
 *         the same table (a cuid comparison never leaks into a visible place while
 *         (a)–(d) can separate the entrants).
 *
 *    Two entrants **share** a final place iff (a)–(d) are all equal, i.e. iff the
 *    tournament's own tiebreak chain cannot separate them. That is deliberately
 *    honest: "rank 3 of group A" and "rank 3 of group B" with identical score and
 *    identical Buchholz have not played each other and nothing in the tournament
 *    decided between them, so inventing an order via the group letter would be a
 *    silent coin flip. `StageGroup.index` only decides the ROW ORDER, never the
 *    number in the rank column.
 *
 * 3. **Playoff stages fold into their parent's boundary.** A `Stage(isPlayoff)`
 *    exists only to resolve one cut of `parentStageId`; it is not a pipeline step
 *    of its own. Its winners advanced and therefore appear in a later segment
 *    anyway. Its losers are folded back into the PARENT stage's segment, where
 *    they all share the parent's cut rank — so they land directly below the cut,
 *    ahead of every entrant the parent ranked lower, and the playoff's own result
 *    (comparator step (b)) orders them among themselves. Modelling the Stichkampf
 *    as its own segment would rank its losers ABOVE the qualifiers of the real
 *    next stage, which is exactly backwards.
 *
 * Withdrawn entrants keep the place their exit stage's table gave them (flagged
 * `withdrawn`), mirroring `computeQualifiers`: a withdrawal removes somebody from
 * the cut, not from the standings.
 *
 * {@link FinalRanking.status} is `"FINAL"` only when the terminal stage is
 * COMPLETED. Before that the entries are a best-effort partial state (useful for
 * a live view, never an Endstand) and every consumer that publishes a result must
 * check the status — see the `Endstand` tab and the kiosk snapshot.
 */

// ─── Shapes ────────────────────────────────────────────────────────────────

/** One stage of the pipeline, plus its ranking and (optionally) its roster. */
export interface FinalRankingStage {
  id: string;
  index: number;
  name: string;
  pairingSystem: StagePairingSystem;
  status: StageStatus;
  isPlayoff: boolean;
  parentStageId: string | null;
  /** `StageEngine.rankStage` output, best first. May be empty (unplayed stage). */
  ranking: StageRanking;
  /**
   * Entrant ids on the stage's `StageSlot` roster, seed order. Optional: only a
   * PARTIAL ranking needs it, to tell "still competing in this stage" from
   * "eliminated at the previous one". A knockout that has played two of three
   * rounds ranks only the entrants that already lost, so without the roster the
   * four remaining players would be sorted into the qualifier's segment as if
   * they had never advanced.
   */
  roster?: string[];
}

export interface FinalRankingInput {
  kind: EntrantKind;
  /** Every stage of the pipeline. Any order — sorted by `index` internally. */
  stages: FinalRankingStage[];
}

export type FinalRankingStatus = "FINAL" | "PARTIAL";

export interface FinalRankingEntry {
  entrantId: string;
  playerId?: string;
  teamId?: string;
  /** Final place. Ties share a place and the next place skips (1, 2, 2, 4). */
  rank: number;
  /** The last stage the entrant actually played — a playoff, where one happened. */
  exitStageId: string;
  exitStageIndex: number;
  exitStageName: string;
  exitStageSystem: StagePairingSystem;
  /**
   * Rank in {@link FinalRankingEntry.exitStageId}'s own table, or `null` while the
   * entrant is still competing there (a stage in progress ranks nobody yet).
   */
  exitRank: number | null;
  /**
   * The stage whose boundary decides this entrant's segment. Equals
   * `exitStageIndex` except for a playoff, which folds into its parent (rule 3).
   */
  boundaryStageIndex: number;
  /** Rank in the boundary stage's table (the parent's, for a folded playoff). */
  boundaryRank: number | null;
  /** Place in the Stichkampf that resolved the parent stage's cut, if any. */
  playoffRank?: number;
  /** True while the entrant is still in an unfinished stage. */
  stillCompeting?: true;
  score: number;
  tiebreaks: { type: TiebreakType; value: number }[];
  withdrawn?: true;
  group?: string | null;
  groupIndex?: number | null;
  groupLabel?: string | null;
}

export interface FinalRankingStageSummary {
  id: string;
  index: number;
  name: string;
  pairingSystem: StagePairingSystem;
  status: StageStatus;
  isPlayoff: boolean;
}

export interface FinalRanking {
  /** `"FINAL"` only once the terminal stage is COMPLETED. */
  status: FinalRankingStatus;
  /** False for a classic single-stage tournament (the ranking is the stage's). */
  multiStage: boolean;
  terminalStageId: string;
  terminalStageComplete: boolean;
  kind: EntrantKind;
  stages: FinalRankingStageSummary[];
  entries: FinalRankingEntry[];
}

// ─── Pure computation ──────────────────────────────────────────────────────

function entrantIdOf(entry: StageRankingEntry, kind: EntrantKind): string | null {
  return slotEntrantId(entry, kind);
}

/**
 * Element-wise comparison of two tiebreak chains, higher value first. Only the
 * shared prefix is compared — a stage whose chain was reconfigured mid-pipeline
 * must not make the comparator depend on array length.
 */
function compareTiebreaks(
  a: { value: number }[],
  b: { value: number }[],
): number {
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i++) {
    if (a[i].value !== b[i].value) return b[i].value - a[i].value;
  }
  return 0;
}

/** Everything the comparator reads, resolved once per entrant. */
interface Candidate {
  entrantId: string;
  boundaryStageIndex: number;
  boundaryRank: number | null;
  playoffRank: number | null;
  score: number;
  tiebreaks: { type: TiebreakType; value: number }[];
  groupIndex: number | null;
  /** Seed on the stage roster — orders entrants nothing has ranked yet. */
  seedIndex: number;
  entry: FinalRankingEntry;
}

/**
 * True when nothing in the tournament separates the two entrants — the condition
 * for sharing a final place. Deliberately excludes `groupIndex` and the entrant
 * id, which only stabilize the row order (see the module doc, rule 2).
 */
function tiedForPlace(a: Candidate, b: Candidate): boolean {
  return (
    a.boundaryRank === b.boundaryRank &&
    a.playoffRank === b.playoffRank &&
    a.score === b.score &&
    compareTiebreaks(a.tiebreaks, b.tiebreaks) === 0 &&
    a.tiebreaks.length === b.tiebreaks.length
  );
}

/** Never-ranked entrants sort above every ranked one (they are still playing). */
function rankKey(rank: number | null): number {
  return rank === null ? -1 : rank;
}

function comparePlaces(a: Candidate, b: Candidate): number {
  if (a.boundaryRank !== b.boundaryRank) {
    return rankKey(a.boundaryRank) - rankKey(b.boundaryRank);
  }
  if (a.boundaryRank === null && a.seedIndex !== b.seedIndex) {
    return a.seedIndex - b.seedIndex;
  }
  const aPlayoff = a.playoffRank ?? Number.POSITIVE_INFINITY;
  const bPlayoff = b.playoffRank ?? Number.POSITIVE_INFINITY;
  if (aPlayoff !== bPlayoff) return aPlayoff - bPlayoff;
  if (a.score !== b.score) return b.score - a.score;
  const byTiebreak = compareTiebreaks(a.tiebreaks, b.tiebreaks);
  if (byTiebreak !== 0) return byTiebreak;
  const aGroup = a.groupIndex ?? Number.POSITIVE_INFINITY;
  const bGroup = b.groupIndex ?? Number.POSITIVE_INFINITY;
  if (aGroup !== bGroup) return aGroup - bGroup;
  return a.entrantId < b.entrantId ? -1 : a.entrantId > b.entrantId ? 1 : 0;
}

function stageSummary(stage: FinalRankingStage): FinalRankingStageSummary {
  return {
    id: stage.id,
    index: stage.index,
    name: stage.name,
    pairingSystem: stage.pairingSystem,
    status: stage.status,
    isPlayoff: stage.isPlayoff,
  };
}

function baseEntry(
  entrantId: string,
  kind: EntrantKind,
  stage: FinalRankingStage,
  row: StageRankingEntry | undefined,
): FinalRankingEntry {
  return {
    entrantId,
    ...(kind === "team" ? { teamId: entrantId } : { playerId: entrantId }),
    rank: 0,
    exitStageId: stage.id,
    exitStageIndex: stage.index,
    exitStageName: stage.name,
    exitStageSystem: stage.pairingSystem,
    exitRank: row?.rank ?? null,
    boundaryStageIndex: stage.index,
    boundaryRank: row?.rank ?? null,
    score: row?.score ?? 0,
    tiebreaks: row?.tiebreaks ?? [],
    ...(row?.withdrawn ? { withdrawn: true as const } : {}),
    ...(row?.group !== undefined ? { group: row.group } : {}),
    ...(row?.groupIndex !== undefined ? { groupIndex: row.groupIndex } : {}),
    ...(row?.groupLabel !== undefined ? { groupLabel: row.groupLabel } : {}),
  };
}

/**
 * The combined ranking. Pure — no DB access, safe to call from a GET and from a
 * unit test with hand-written stage rankings.
 *
 * @throws StageError NO_STAGES for an empty pipeline (the Phase-1 backfill
 *   guarantees at least one stage; an empty list means the invariant is broken and
 *   guessing a ranking would publish a wrong Endstand).
 */
export function computeFinalRanking(input: FinalRankingInput): FinalRanking {
  const { kind } = input;
  const stages = [...input.stages].sort((a, b) => a.index - b.index);

  if (stages.length === 0) {
    throw new StageError(
      "NO_STAGES",
      "Cannot build a final ranking for a tournament with no Stage row",
    );
  }

  const terminal = stages[stages.length - 1];
  const terminalStageComplete = terminal.status === "COMPLETED";
  const status: FinalRankingStatus = terminalStageComplete ? "FINAL" : "PARTIAL";
  const summaries = stages.map(stageSummary);

  // A classic tournament IS its single stage, so its Endstand must be that
  // stage's own table, rank column included. The general path below would
  // reproduce it (competition ranking over the same order — `calculateStandings`
  // and `calculateKoRanking` both number 1, 2, 2, 4), but short-circuiting keeps
  // the guarantee mechanical rather than argued, and costs one comparison.
  if (stages.length === 1) {
    const entries: FinalRankingEntry[] = [];
    for (const row of terminal.ranking) {
      const entrantId = entrantIdOf(row, kind);
      if (!entrantId) continue;
      entries.push({ ...baseEntry(entrantId, kind, terminal, row), rank: row.rank });
    }
    return {
      status,
      multiStage: false,
      terminalStageId: terminal.id,
      terminalStageComplete,
      kind,
      stages: summaries,
      entries,
    };
  }

  const byId = new Map(stages.map((stage) => [stage.id, stage]));
  /** Playoff stage id → the stage whose cut it resolves (rule 3). */
  const foldInto = new Map<string, FinalRankingStage>();
  for (const stage of stages) {
    if (!stage.isPlayoff || !stage.parentStageId) continue;
    const parent = byId.get(stage.parentStageId);
    // A playoff whose parent is gone (a hand-edited pipeline, a partial restore)
    // is treated as an ordinary stage rather than dropped — its entrants must
    // still appear in the Endstand.
    if (parent) foldInto.set(stage.id, parent);
  }

  /** Per stage: entrantId → its ranking row. */
  const rows = new Map<string, Map<string, StageRankingEntry>>();
  for (const stage of stages) {
    const map = new Map<string, StageRankingEntry>();
    for (const row of stage.ranking) {
      const entrantId = entrantIdOf(row, kind);
      if (entrantId) map.set(entrantId, row);
    }
    rows.set(stage.id, map);
  }

  /**
   * The deepest stage each entrant took part in — ranked there, or merely on its
   * roster while it is still being played.
   */
  const deepest = new Map<string, FinalRankingStage>();
  const seedIndexes = new Map<string, number>();
  for (const stage of stages) {
    const members = new Set<string>([
      ...(rows.get(stage.id)?.keys() ?? []),
      ...(stage.roster ?? []),
    ]);
    (stage.roster ?? []).forEach((entrantId, i) => {
      if (!seedIndexes.has(`${stage.id}:${entrantId}`)) {
        seedIndexes.set(`${stage.id}:${entrantId}`, i);
      }
    });
    for (const entrantId of members) {
      const current = deepest.get(entrantId);
      if (!current || stage.index > current.index) deepest.set(entrantId, stage);
    }
  }

  const candidates: Candidate[] = [];
  for (const [entrantId, exitStage] of deepest) {
    const exitRow = rows.get(exitStage.id)?.get(entrantId);
    const entry = baseEntry(entrantId, kind, exitStage, exitRow);
    const parent = foldInto.get(exitStage.id);

    if (parent) {
      // Folded playoff: the segment (and therefore the place) is the PARENT's
      // cut; the playoff only orders the entrants inside that shared rank.
      const parentRow = rows.get(parent.id)?.get(entrantId);
      entry.boundaryStageIndex = parent.index;
      entry.boundaryRank = parentRow?.rank ?? exitRow?.rank ?? null;
      if (exitRow) entry.playoffRank = exitRow.rank;
      if (parentRow) {
        entry.score = parentRow.score;
        entry.tiebreaks = parentRow.tiebreaks;
        if (parentRow.withdrawn) entry.withdrawn = true;
        if (parentRow.group !== undefined) entry.group = parentRow.group;
        if (parentRow.groupIndex !== undefined) entry.groupIndex = parentRow.groupIndex;
        if (parentRow.groupLabel !== undefined) entry.groupLabel = parentRow.groupLabel;
      }
    }

    if (!exitRow) entry.stillCompeting = true;

    candidates.push({
      entrantId,
      boundaryStageIndex: entry.boundaryStageIndex,
      boundaryRank: entry.boundaryRank,
      playoffRank: entry.playoffRank ?? null,
      score: entry.score,
      tiebreaks: entry.tiebreaks,
      groupIndex: entry.groupIndex ?? null,
      seedIndex: seedIndexes.get(`${exitStage.id}:${entrantId}`) ?? Number.MAX_SAFE_INTEGER,
      entry,
    });
  }

  // Segments: deepest boundary first. Places never cross a segment border, so the
  // sort is per segment and the rank counter simply continues.
  const segments = new Map<number, Candidate[]>();
  for (const candidate of candidates) {
    const bucket = segments.get(candidate.boundaryStageIndex);
    if (bucket) bucket.push(candidate);
    else segments.set(candidate.boundaryStageIndex, [candidate]);
  }

  const entries: FinalRankingEntry[] = [];
  let position = 0;
  for (const boundaryIndex of [...segments.keys()].sort((a, b) => b - a)) {
    const bucket = segments.get(boundaryIndex)!;
    bucket.sort(comparePlaces);
    let previous: Candidate | null = null;
    let previousRank = 0;
    for (const candidate of bucket) {
      position += 1;
      const rank =
        previous && tiedForPlace(previous, candidate) ? previousRank : position;
      candidate.entry.rank = rank;
      entries.push(candidate.entry);
      previous = candidate;
      previousRank = rank;
    }
  }

  return {
    status,
    multiStage: true,
    terminalStageId: terminal.id,
    terminalStageComplete,
    kind,
    stages: summaries,
    entries,
  };
}

// ─── Database-backed loader ────────────────────────────────────────────────

/**
 * Load every stage's ranking and combine them.
 *
 * **Fail-soft per stage, by design.** `rankStage` throws `EMPTY_ROSTER` for a
 * stage whose feeding transition never ran (a WAM stage ranks its groups since A9); a
 * pipeline in that state must still produce the Endstand of the stages that WERE
 * played, because the alternative is a 500 on the public standings page. Such a
 * stage contributes an empty ranking (and its roster, if it has one, so its
 * entrants still show as "still competing"). A non-`StageError` still propagates.
 *
 * `kind` comes from stage 0's pairing system: a pipeline never mixes team and
 * individual stages (`validatePipeline` forbids it).
 */
export async function loadFinalRanking(
  tournament: Tournament,
  client: StageExecutor = defaultDb,
  /**
   * `publicView`: the public standings page (team leagues, Phase 6 item 7) —
   * a team knockout stage gives a match whose captain report the division
   * holds back no winner yet (`StageContext.publicView`).
   */
  options: { publicView?: boolean } = {},
): Promise<FinalRanking> {
  const stageRows = await client.stage.findMany({
    where: { tournamentId: tournament.id },
    orderBy: { index: "asc" },
  });

  if (stageRows.length === 0) {
    throw new StageError(
      "NO_STAGES",
      `Tournament ${tournament.id} has no Stage row — the stage backfill invariant is broken`,
      { tournamentId: tournament.id },
    );
  }

  const kind = entrantKind(stageRows[0].pairingSystem);
  const stages: FinalRankingStage[] = [];

  for (const stage of stageRows) {
    const loaded = await loadStageContext(tournament, stage, client);
    const ctx = options.publicView ? { ...loaded, publicView: true } : loaded;
    const roster = slotEntrantIds(ctx.slots, kind);

    let ranking: StageRanking = [];
    try {
      ranking = await getStageEngine(stage.pairingSystem).rankStage(ctx);
    } catch (err) {
      if (!isStageError(err)) throw err;
    }

    stages.push({
      id: stage.id,
      index: stage.index,
      name: stage.name,
      pairingSystem: stage.pairingSystem,
      status: stage.status,
      isPlayoff: stage.isPlayoff,
      parentStageId: stage.parentStageId,
      ranking,
      roster,
    });
  }

  return computeFinalRanking({ kind, stages });
}
