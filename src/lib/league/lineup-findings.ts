/**
 * The rule findings of a league lineup (league WTO port, phase 4;
 * docs/plans/league-wto-port.md, docs/plans/league-wto-rules.md §§ 12 (4),
 * 13, 14 (3), 15 (3)–(5)). Pure: the lineup writer, the report writers and
 * the offline re-check build them, the views read them
 * (`MatchLineup.findings`, JSON).
 *
 * SVW WTO § 15 (3) / (4): a wrong lineup is played and corrected by the
 * director afterwards. Under the violation mode WARN a captain's lineup that
 * breaks a rule is accepted (boards built) and each breach is kept here, for
 * the director; a block the director accepted on his own submission is kept
 * too, marked accepted. When a result is reported the rules that need results
 * or other matches' dates are judged again (stage `report`): one team per
 * Spieltag (§ 12 (4)), the forfeits within the team (§ 14 (3) Satz 4), the
 * lock-in (§ 12 (3)), and the players who appeared at the boards (§ 15 (3)).
 *
 * A finding names the player by the name the lineup shows (the trail's form)
 * — never an e-mail, a birth date or an identity key.
 */
import type { BoardOutcome, LineupRule, LineupSideKey, LineupViolation } from "./lineup-rules";
import { LINEUP_RULES } from "./lineup-rules";

/** When a finding was made: at the lineup's submission, or when a result was reported. */
export type FindingStage = "lineup" | "report";

/**
 * The sanction of a finding, written as the official score
 * (`BoardPairing.officialResult`; DWZ keeps the played result, § 15 (3)
 * Satz 6): `applied` / `lifted` (the official score cleared again).
 * - § 15 (3) Satz 1 (`minPlayers`): applied automatically under WARN when a
 *   result is written; lifted for good by the director.
 * - § 15 (4) Satz 1 (an ineligible player) and § 15 (3) Satz 3 (players
 *   nominated too low): applied and lifted by the director's one click
 *   (`sanctionPlan`; "Dies muss von der zuständigen Spielleitung korrigiert
 *   werden"), `sanctionById` / `sanctionAt` / `sanctionBoards` record it.
 * Absent: no sanction.
 */
export type FindingSanction = "applied" | "lifted";

export interface LineupFinding {
  rule: LineupRule;
  stage: FindingStage;
  /** The board named; null: the lineup as a whole. */
  board: number | null;
  /** The player's name as the lineup shows it; null: no player named. */
  name: string | null;
  /** The explanation's numbers (`count`, `limit`, `team`, `position`). */
  params?: Record<string, number>;
  foundAt: string;
  /** Who accepted it (the director's submission with the block acknowledged); null = open. */
  acceptedById: string | null;
  acceptedAt: string | null;
  sanction?: FindingSanction;
  /** The director who applied / lifted the sanction (absent: automatic). */
  sanctionById?: string | null;
  sanctionAt?: string;
  /** The boards whose official score the sanction set (absent: every board of the match). */
  sanctionBoards?: number[];
}

const RULES: ReadonlySet<string> = new Set(LINEUP_RULES);
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** A stored `findings` value read leniently (an unreadable entry is dropped). */
export function readFindings(stored: unknown): LineupFinding[] {
  if (!Array.isArray(stored)) return [];
  const out: LineupFinding[] = [];
  for (const raw of stored) {
    if (!isRecord(raw) || typeof raw.rule !== "string" || !RULES.has(raw.rule)) continue;
    const params = isRecord(raw.params)
      ? Object.fromEntries(Object.entries(raw.params).filter((e): e is [string, number] => typeof e[1] === "number"))
      : undefined;
    out.push({
      rule: raw.rule as LineupRule,
      stage: raw.stage === "report" ? "report" : "lineup",
      board: typeof raw.board === "number" ? raw.board : null,
      name: str(raw.name),
      ...(params && Object.keys(params).length > 0 ? { params } : {}),
      foundAt: str(raw.foundAt) ?? new Date(0).toISOString(),
      acceptedById: str(raw.acceptedById),
      acceptedAt: str(raw.acceptedAt),
      ...(raw.sanction === "applied" || raw.sanction === "lifted" ? { sanction: raw.sanction } : {}),
      ...(raw.sanctionById !== undefined ? { sanctionById: str(raw.sanctionById) } : {}),
      ...(str(raw.sanctionAt) ? { sanctionAt: str(raw.sanctionAt)! } : {}),
      ...(Array.isArray(raw.sanctionBoards) ? { sanctionBoards: raw.sanctionBoards.filter((b): b is number => typeof b === "number") } : {}),
    });
  }
  return out;
}

/** The stored value of a list (null for none). */
export function findingsValue(findings: readonly LineupFinding[]): LineupFinding[] | null {
  return findings.length > 0 ? findings.map((f) => ({ ...f })) : null;
}

/** One finding's identity: the same breach found again keeps its first finding (time, acceptance, sanction). */
export function findingKey(f: Pick<LineupFinding, "stage" | "rule" | "board" | "name">): string {
  return `${f.stage}|${f.rule}|${f.board ?? "-"}|${f.name ?? "-"}`;
}

/**
 * The findings of one side's violations: one per violation (`duplicate`
 * names every board of the player). `names` maps a person key (and
 * `board:<n>`) to the name the lineup shows; `accepted` = the director accepted them with his
 * submission.
 */
export function findingsOfViolations(
  violations: readonly LineupViolation[],
  input: {
    side: LineupSideKey;
    stage: FindingStage;
    names: ReadonlyMap<string, string>;
    now: Date;
    accepted?: { byId: string | null } | null;
  },
): LineupFinding[] {
  const at = input.now.toISOString();
  const out = new Map<string, LineupFinding>();
  for (const v of violations) {
    if (v.side !== input.side) continue;
    const boards = v.boards ?? [v.board];
    for (const board of boards) {
      const f: LineupFinding = {
        rule: v.rule,
        stage: input.stage,
        board,
        // The person named, else whoever sits on the board (`board:<n>`, a board-order violation).
        name: (v.person ? input.names.get(v.person) : board !== null ? input.names.get(`board:${board}`) : undefined) ?? null,
        ...(v.params ? { params: { ...v.params } } : {}),
        foundAt: at,
        acceptedById: input.accepted ? input.accepted.byId : null,
        acceptedAt: input.accepted ? at : null,
      };
      out.set(findingKey(f), f);
    }
  }
  return [...out.values()];
}

/**
 * The findings of one stage replaced by `fresh`, the other stage's kept: a
 * breach found again keeps its first time, an acceptance and its sanction
 * (fresh params win; a fresh acceptance is taken too); one no longer found goes (the facts changed — a lineup
 * withdrawn elsewhere, a result corrected).
 */
export function replaceStageFindings(existing: readonly LineupFinding[], stage: FindingStage, fresh: readonly LineupFinding[]): LineupFinding[] {
  const before = new Map(existing.filter((f) => f.stage === stage).map((f) => [findingKey(f), f]));
  const kept = existing.filter((f) => f.stage !== stage);
  const freshKeys = new Set(fresh.map(findingKey));
  const next = fresh.map((f) => {
    const old = before.get(findingKey(f));
    if (!old) return f;
    return {
      ...f,
      foundAt: old.foundAt,
      // Accepted once stays accepted; an acceptance now (the director's submission) counts too.
      acceptedById: old.acceptedAt !== null ? old.acceptedById : f.acceptedById,
      acceptedAt: old.acceptedAt ?? f.acceptedAt,
      ...(old.sanction ? sanctionFields(old) : f.sanction ? sanctionFields(f) : {}),
    };
  });
  // A finding whose sanction stands (its official score is on the boards)
  // stays until the director lifts it, even when the facts changed.
  const standing = [...before.values()].filter((f) => f.sanction === "applied" && !freshKeys.has(findingKey(f)));
  return [...kept, ...next, ...standing];
}

function sanctionFields(f: LineupFinding): Partial<LineupFinding> {
  return {
    sanction: f.sanction,
    ...(f.sanctionById !== undefined ? { sanctionById: f.sanctionById } : {}),
    ...(f.sanctionAt !== undefined ? { sanctionAt: f.sanctionAt } : {}),
    ...(f.sanctionBoards !== undefined ? { sanctionBoards: [...f.sanctionBoards] } : {}),
  };
}

/**
 * The findings a lineup keeps when its match's boards are rebuilt (the other
 * side's new lineup, the team pairing editor): its submission's (stage
 * `lineup`), without any sanction — the official scores went with the boards.
 */
export function lineupStageOnly(findings: readonly LineupFinding[]): LineupFinding[] {
  return findings
    .filter((f) => f.stage === "lineup")
    .map((f) => {
      const { sanction: _s, sanctionById: _b, sanctionAt: _a, sanctionBoards: _x, ...rest } = f;
      return rest;
    });
}

/** Whether two lists hold the same findings (no write when nothing changed). */
export function sameFindings(a: readonly LineupFinding[], b: readonly LineupFinding[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Findings still open (not accepted by the director). */
export function openFindings(findings: readonly LineupFinding[]): LineupFinding[] {
  return findings.filter((f) => f.acceptedById === null && f.acceptedAt === null);
}

// ─── § 15 (3): the players at the boards ──────────────────────────────────

/** A board as the minimum-players rule reads it. */
export interface PresenceBoard {
  boardNumber: number;
  result: string;
  whiteIsHome: boolean | null;
  whitePlayerId: string | null;
  blackPlayerId: string | null;
}

/**
 * The players of a side who appeared at the boards (SVW WTO § 15 (3) Satz 1:
 * "erscheint sie mit weniger als vier Spielern an den Brettern"): a seat with
 * a player whose board the side did not lose by forfeit. A board without a
 * result counts as not decided: the rule is judged on complete reports only.
 */
export function playersAtBoards(boards: readonly PresenceBoard[], side: LineupSideKey, outcomes: ReadonlyMap<number, BoardOutcome>): number {
  let n = 0;
  for (const b of boards) {
    const whiteIsHome = b.whiteIsHome !== false;
    const homePlayer = whiteIsHome ? b.whitePlayerId : b.blackPlayerId;
    const awayPlayer = whiteIsHome ? b.blackPlayerId : b.whitePlayerId;
    const player = side === "home" ? homePlayer : awayPlayer;
    if (player === null) continue;
    const o = outcomes.get(b.boardNumber);
    if (!o) continue;
    if (side === "home" ? o.homeForfeit : o.awayForfeit) continue;
    n++;
  }
  return n;
}

/**
 * Which side is short of players at the boards (§ 15 (3) Satz 1, the division's
 * `minPlayers`; § 15 (7): half the boards): `both` when both are (Satz 2 names
 * only "beide Mannschaften treten nicht an" — the director decides), null when
 * neither is or the rule is off.
 */
export function shortSide(present: { home: number; away: number }, minPlayers: number | null): LineupSideKey | "both" | null {
  if (minPlayers === null || minPlayers <= 0) return null;
  const home = present.home < minPlayers;
  const away = present.away < minPlayers;
  if (home && away) return "both";
  return home ? "home" : away ? "away" : null;
}

/**
 * The official score of a match lost by `short` (§ 15 (3) Satz 1: "für sie
 * als verloren und für den Gegner als gewonnen … Partieresultat jeweils +:-
 * zugunsten des Gegners"): every board won by forfeit for the other side.
 */
export function shortSideOfficialResults(
  boards: readonly (Pick<PresenceBoard, "whiteIsHome"> & { id: string })[],
  short: LineupSideKey,
): { boardPairingId: string; officialResult: "WHITE_WIN_FORFEIT" | "BLACK_WIN_FORFEIT" }[] {
  return boards.map((b) => {
    const whiteIsHome = b.whiteIsHome !== false;
    const whiteLoses = (short === "home") === whiteIsHome;
    return { boardPairingId: b.id, officialResult: whiteLoses ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT" };
  });
}

/** A finding as a team official sees it: no user id (who accepted it is the director's). */
export interface OfficialFindingJson {
  rule: LineupRule;
  stage: FindingStage;
  board: number | null;
  name: string | null;
  params?: Record<string, number>;
  foundAt: string;
  accepted: boolean;
  sanction?: FindingSanction;
  /** The boards a director's sanction covers (absent: the automatic one, every board). */
  sanctionBoards?: number[];
}

export function officialFindingsJson(findings: readonly LineupFinding[]): OfficialFindingJson[] {
  return findings.map((f) => ({
    rule: f.rule,
    stage: f.stage,
    board: f.board,
    name: f.name,
    ...(f.params ? { params: f.params } : {}),
    foundAt: f.foundAt,
    accepted: f.acceptedById !== null || f.acceptedAt !== null,
    ...(f.sanction ? { sanction: f.sanction } : {}),
    ...(f.sanction && f.sanctionBoards ? { sanctionBoards: [...f.sanctionBoards] } : {}),
  }));
}

