/**
 * The lineup goldens of the Portal64 oracle (scripts/portal64-oracle/README.md,
 * docs/plans/team-leagues-diff-findings.md "Portal64 oracle"): one reported
 * team match → the rules of Portal64's result-report observers it violates.
 *
 * The shape is meant for Phase 4 (`src/lib/league/lineup-rules.ts`) to
 * consume: `fixtures/real/portal64/lineups.json` holds `{ meta, cases: [{ id,
 * input: LineupCase, output: { violations: LineupViolation[] } }] }`.
 * Underscore prefix: a helper module, vitest-free (run.ts imports its types).
 */

/** One board of the report: the two players (null = seat left empty) and the outcome. */
export interface LineupBoard {
  /** Person id of the home player, null = the seat was left empty ("entfällt"). */
  home: number | null;
  away: number | null;
  /**
   * Outcome id of Portal64's ErgebnisAnzeige: 1 ½:½, 2 1:0, 3 0:1, 4 +:- (home
   * wins by forfeit), 5 -:+ (away wins by forfeit), 6 -:- (both forfeit).
   */
  result: 1 | 2 | 3 | 4 | 5 | 6;
}

/**
 * A squad entry: the person and its rank in the squad list (1 = top board).
 * Without `LineupCase.teams` the list is the fielding team's own; with it,
 * the club's one list across its teams (OpenPairing's `SquadEntry.rank`).
 */
export interface SquadEntry {
  person: number;
  rank: number;
  /** A guest player (Gastspieler) of the team's club this season. */
  guest?: boolean;
  /** Regular of club team N (1 = "I"); null / absent = a substitute. */
  teamNumber?: number | null;
}

/** A row of Portal64's per-team squad (`Kader`: person, `Brettnr` 1..n in the fielding team). */
export interface KaderEntry {
  person: number;
  brettnr: number;
}

export interface LineupCase {
  id: string;
  /** What the case tests, in words. */
  note: string;
  squads: { home: SquadEntry[]; away: SquadEntry[] };
  /**
   * The fielding teams' numbers in their clubs (null = the squad is the
   * team's own list). Absent: both null.
   */
  teams?: { home: number | null; away: number | null };
  /**
   * What Portal64 is given as each team's `Kader` (one list per team, ranks
   * 1..n: `getKaderMitNamen`, verbandsspezifisch/svw/mannschaft.php), derived
   * from the club list by the generator (`portal64Kader` in
   * scripts/portal64-oracle/generate.ts). Absent: the squad itself, `Brettnr` = rank.
   */
  kader?: { home: KaderEntry[]; away: KaderEntry[] };
  boards: LineupBoard[];
  /** Guest players a team may field per match (Turnier.AnzGastspieler; 0 = rule off). */
  guestQuota?: number;
  /** Forfeits a player may have in the season (Extra.maxByes). */
  forfeitCap?: number;
  /**
   * Earlier results of a player for the team this season: by default forfeit
   * losses ("-") against other teams. `elobase` another outcome as Portal64
   * stores it ("+" won by forfeit, "1" / "0" / "R" played); `opponent`
   * "current" = against today's opponent (the first leg of a double round).
   */
  earlierForfeits?: { side: "home" | "away"; person: number; count: number; opponent?: "current"; elobase?: "-" | "+" | "1" | "0" | "R" }[];
  /**
   * The Gastspieler rows, given one by one (absent: one row per squad entry
   * flagged `guest`, the club's own, this season): `club` "other" = a guest
   * row of another club, `season` "previous" = last season's, a row listed
   * twice is stored twice. A squad entry is `guest` for OpenPairing exactly
   * when an own, current row names it.
   */
  guestRows?: { side: "home" | "away"; person: number; club: "own" | "other"; season: "current" | "previous" }[];
}

/**
 * A violated rule, by observer:
 *   boardOrder      isReihenfolgeKorrekt — a board's squad rank is below the previous staffed board's
 *   tooHigh         isNiemandZuHoch — Kader rank < board index (0-based): a player at least two boards below his rank
 *   emptyNotLast    isEntfaelltZuletzt — a staffed board after an empty one (one message per such board, none names it;
 *                   boards 2..n only: P17)
 *   emptyNotForfeit isEntfaelltKampflos — an empty seat whose outcome is not a forfeit
 *   duplicate       isSpielerDoppelt — a person on two boards (one list for both teams)
 *   duplicateBoards breakOnDoppeleinsatz — a person on more boards than allowed (board numbers listed)
 *   guestQuota      anzahlGastspieler — more guest players than the quota
 *   forfeitCap      anzahlKampflose — a player's forfeits (earlier + this board) above the cap
 */
export type LineupRule =
  | "boardOrder"
  | "tooHigh"
  | "emptyNotLast"
  | "emptyNotForfeit"
  | "duplicate"
  | "duplicateBoards"
  | "guestQuota"
  | "forfeitCap";

export interface LineupViolation {
  rule: LineupRule;
  side: "home" | "away" | null;
  /** The board the message names (1-based); a list for duplicateBoards; null when it names none. */
  board: number | number[] | null;
  /** tooHigh: the squad rank the message names ("gemeldet an: N"; null = the player has none). */
  rank?: number | null;
  /** guestQuota: the guest players counted; forfeitCap: the player's forfeits (earlier + this board). */
  count?: number;
}

export interface LineupGolden {
  meta: Record<string, unknown>;
  cases: { id: string; input: LineupCase; output: { violations: LineupViolation[] } }[];
}
