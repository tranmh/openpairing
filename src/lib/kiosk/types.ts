import type { LeagueTableNote } from "@/lib/league/table-notes";
import type { MatchCard } from "@/lib/league/match-card";
import type { PublicMatch } from "@/lib/knockout/load-public-bracket";
import type { StageStatus, TimeControlType, TournamentType } from "@/generated/prisma/client";
import type { buildCrosstableMatrix, buildTeamCrosstableMatrix } from "@/lib/reports/crosstable";
import type { StageRoundLabelData } from "@/lib/stages/round-label";

/**
 * Stage awareness of the kiosk snapshots (docs/plans/multi-stage-pipeline.md
 * §Public/kiosk: "add `phases[]` + `activeStageId` + stage labels on
 * round/standings shapes").
 *
 * **Backward compatibility.** Every field added here is OPTIONAL, and every field
 * that already existed keeps its meaning. That matters even though nothing caches a
 * kiosk snapshot server-side — there is no snapshot table, no `unstable_cache`, no
 * ISR, and all seven polling routes answer `Cache-Control: no-store` — because two
 * older payloads still reach a reader:
 *
 *  - the SSR-hydrated snapshot a `KioskShell` is already holding when the code
 *    changes under it (its `snapshots` state survives until the next poll), and
 *  - the downloadable public JSON (`src/lib/export/public-json.ts`), whose envelope
 *    `version` documents the CONTRACT, not the payload's optional extras — a file
 *    someone saved yesterday must still open.
 *
 * So the view components must tolerate `stages === undefined` (a classic
 * tournament never sends it at all), and `PUBLIC_JSON_VERSION` does not move.
 *
 * A **classic (single-stage) tournament sends none of these fields**: the loader
 * short-circuits on `stages.length <= 1` and returns the shared empty context, so
 * its snapshots are byte-identical to before.
 */
export type KioskStageSummary = {
  id: string;
  index: number;
  name: string;
  /** `StagePairingSystem` — widened to string so the snapshot stays plain JSON. */
  system: string;
  status: StageStatus;
  isPlayoff: boolean;
};

/** One row of the combined Endstand carried on a completed pipeline's snapshot. */
export type KioskFinalRankingRow = {
  rank: number;
  entrantId: string;
  name: string;
  /** Name of the stage the entrant's tournament ended in. */
  exitStageName: string;
};

/**
 * Stage fields shared by every snapshot shape. Intersected into the existing
 * unions so each member gains them without any of its own fields moving.
 */
export type KioskStageContext = {
  /** The whole pipeline, `index` ASC. Absent for a single-stage tournament. */
  stages?: KioskStageSummary[];
  activeStageId?: string | null;
  /** The stage this snapshot's content belongs to. */
  stageId?: string | null;
  stageName?: string | null;
  /**
   * Translation-free label data for the snapshot's round
   * (src/lib/stages/round-label.ts) — the client owns the translator.
   */
  stageRoundLabel?: StageRoundLabelData | null;
  /**
   * The combined final ranking, present ONLY once the terminal stage is COMPLETED
   * (`FinalRanking.status === "FINAL"`). Absent means "not final yet" — a kiosk must
   * never show a provisional table as the Endstand.
   */
  finalRanking?: KioskFinalRankingRow[] | null;
};

export type KioskStandingsRowIndividual = {
  rank: number;
  playerId: string;
  name: string;
  rating: number;
  score: number;
  tiebreaks: { type: string; value: number }[];
  withdrawn: boolean;
};

export type KioskStandingsRowTeam = {
  rank: number;
  teamId: string;
  name: string;
  shortName: string | null;
  averageRating: number;
  matchPoints: number;
  gamePoints: number;
  tiebreaks: { type: string; value: number }[];
  /**
   * Team leagues: the row's promotion / relegation zone of a division table
   * (`divisionZones`); absent without zones. `zoneUndecided`: a shared rank
   * across the zone border.
   */
  zone?: "PROMOTION" | "RELEGATION";
  zoneUndecided?: boolean;
  /** The PLAYOFF marker: a play-off place for `zone` (Phase 2b). */
  zonePlayoff?: boolean;
  /** Its totals carry a deduction (a penalty, the § 15 (6) rule): the footnote mark (Phase 2b). */
  deducted?: boolean;
  /**
   * Team leagues, Phase 6 item 8: a withdrawn team of a league division's
   * table (muted, as on the public division table). Sent only for a division
   * of a league season; absent elsewhere (non-league snapshots unchanged).
   */
  withdrawn?: true;
};

export type KioskTiebreakColumn = { type: string; abbreviation: string };

/**
 * One `StageGroup` of a grouped round-robin stage — the same groups, entrants,
 * ranks and tiebreaks as `loadStageStandings`' `grouped` variant
 * (src/lib/stages/standings.ts) and the public standings page: an independent
 * table per group, ranks restarting at 1 (the groups never played each other).
 */
export type KioskStandingsGroup<Row> = {
  groupId: string;
  /** `StageGroup.index`: the groups arrive in this order. */
  index: number;
  /** The persisted group label ("Gruppe A"), shown as the table's heading. */
  label: string;
  rows: Row[];
  tiebreakColumns: KioskTiebreakColumn[];
  tiebreaksDroppedUnrated?: boolean;
};

/**
 * Fields of the `grouped` standings variant (docs/plans/open-issues-after-
 * refactoring.md A12). Added, not changed: a stage without groups keeps sending
 * `individual` / `team` exactly as before; `kind` says which row shape the
 * groups carry.
 */
type KioskGroupedStandingsFields = {
  variant: "grouped";
  tournamentName: string;
  tournamentType: TournamentType;
  ratedFide: boolean;
  fideRatingType: string;
  round: number | null;
  totalRounds: number;
  updatedAt: string;
};

export type KioskStandingsSnapshot = KioskStageContext &
  (
  | {
      variant: "individual";
      tournamentName: string;
      tournamentType: TournamentType;
      ratedFide: boolean;
      fideRatingType: string;
      round: number | null;
      totalRounds: number;
      rows: KioskStandingsRowIndividual[];
      tiebreakColumns: KioskTiebreakColumn[];
      tiebreaksDroppedUnrated?: boolean;
      updatedAt: string;
    }
  | {
      variant: "team";
      tournamentName: string;
      tournamentType: TournamentType;
      ratedFide: boolean;
      fideRatingType: string;
      round: number | null;
      totalRounds: number;
      rows: KioskStandingsRowTeam[];
      tiebreakColumns: KioskTiebreakColumn[];
      tiebreaksDroppedUnrated?: boolean;
      /** A league division's footnotes (`leagueTableNotes`, Phase 2b); absent without any. */
      notes?: LeagueTableNote[];
      /**
       * Team leagues, Phase 6 item 8: the table is a division of a league
       * season — the view adds what the public division table shows beside
       * zones and notes (the tiebreak names in a legend, withdrawn rows).
       * Absent for every other tournament.
       */
      leagueDivision?: true;
      updatedAt: string;
    }
  | {
      variant: "wam";
      tournamentName: string;
      tournamentType: TournamentType;
      ratedFide: boolean;
      fideRatingType: string;
      groups: {
        groupName: string;
        completedRounds: number;
        totalRounds: number;
        rows: KioskStandingsRowIndividual[];
        tiebreakColumns: KioskTiebreakColumn[];
        tiebreaksDroppedUnrated?: boolean;
      }[];
      updatedAt: string;
    }
  | (KioskGroupedStandingsFields & {
      kind: "individual";
      groups: KioskStandingsGroup<KioskStandingsRowIndividual>[];
    })
  | (KioskGroupedStandingsFields & {
      kind: "team";
      groups: KioskStandingsGroup<KioskStandingsRowTeam>[];
    })
  );

export type KioskChess960Info = {
  mode: "TOURNAMENT" | "ROUND" | "GAME";
  // Resolved SP for TOURNAMENT/ROUND modes; null in GAME mode (rows carry SPs)
  sp: number | null;
};

export type KioskPairingRowIndividual = {
  id: string;
  boardNumber: number;
  whitePlayer: { id: string; name: string };
  blackPlayer: { id: string; name: string } | null;
  result: string;
  /** A Swiss encounter's score so far ("2 : 1"). */
  encounterScore?: string;
  /** A knockout match of several games: the same for all of them. */
  match?: string;
  /** The section the game belongs to, where the match has several formats. */
  format?: TimeControlType;
  weight?: number;
  group: string | null;
  // Chess960 GAME mode: this game's Scharnagl number
  chess960Sp: number | null;
  // Matched broadcast game, when one exists.
  liveGame: KioskLiveGameRef | null;
};

/** Pointer to a matched broadcast game for live badges. */
export type KioskLiveGameRef = { id: string; live: boolean };

export type KioskPairingRowTeamBoard = {
  boardNumber: number;
  whitePlayerName: string;
  blackPlayerName: string | null;
  result: string;
  /** Team leagues, Phase 5 review m19: the director's official score of the board, when it differs from `result`. */
  officialResult?: string;
  liveGame?: KioskLiveGameRef | null;
  // Chess960 GAME mode: this game's Scharnagl number
  chess960Sp: number | null;
};

/** A team match's date, venue and postponed marker (team leagues, Phase 3). */
export type KioskMatchFacts = {
  at: string | null;
  venueName: string | null;
  venueAddress: string | null;
  postponed: boolean;
  postponedFrom: string | null;
};

export type KioskPairingRowTeam = {
  id: string;
  /** As `KioskPairingRowIndividual`. */
  match?: string;
  format?: TimeControlType;
  weight?: number;
  homeTeam: { id: string; name: string };
  awayTeam: { id: string; name: string } | null;
  homeScore: number;
  awayScore: number;
  /** null: no date or venue known. Optional: older snapshots lack it. */
  facts?: KioskMatchFacts | null;
  boards: KioskPairingRowTeamBoard[];
  /**
   * Team leagues, Phase 5 review M1 (`matchResultMarks`): "unconfirmed" — a
   * captain's result not approved yet, shown; "held" — not released before
   * approval: the boards are shown open and the score 0–0. Absent: as entered.
   */
  report?: "unconfirmed" | "held";
  /** Phase 5 review m19: the match score counts a board's official score (the boards' played results do not add up to it). */
  official?: true;
  /**
   * Phase 6 review M1: a lineup division's match whose lineups are not public
   * yet (`matchLineupsPublic`): the boards carry no names (empty strings).
   */
  lineupsHidden?: true;
  /** League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's match — never played, counted for nobody. */
  struck?: true;
};

export type KioskPairingsSnapshot = KioskStageContext &
  (
  | {
      variant: "individual";
      tournamentName: string;
      tournamentType: TournamentType;
      round: number;
      roundStatus: string;
      availableRounds: { roundNumber: number; status: string }[];
      chess960: KioskChess960Info | null;
      pairings: KioskPairingRowIndividual[];
      updatedAt: string;
    }
  | {
      variant: "wam";
      tournamentName: string;
      tournamentType: TournamentType;
      round: number;
      roundStatus: string;
      availableRounds: { roundNumber: number; status: string }[];
      chess960: KioskChess960Info | null;
      groups: { groupName: string; pairings: KioskPairingRowIndividual[] }[];
      updatedAt: string;
    }
  | {
      variant: "team";
      tournamentName: string;
      tournamentType: TournamentType;
      round: number;
      roundStatus: string;
      availableRounds: { roundNumber: number; status: string }[];
      chess960: KioskChess960Info | null;
      teamPairings: KioskPairingRowTeam[];
      updatedAt: string;
    }
  | {
      variant: "empty";
      tournamentName: string;
      tournamentType: TournamentType;
      updatedAt: string;
    }
  );

export type KioskLatestResultEntry =
  | {
      pairingId: string;
      kind: "individual";
      roundNumber: number;
      boardNumber: number;
      whitePlayerName: string;
      blackPlayerName: string | null;
      result: string;
      /** A Swiss encounter's score ("2 : 1"). */
      encounterScore?: string;
      updatedAt: string;
    }
  | {
      pairingId: string;
      kind: "team-match";
      roundNumber: number;
      homeTeamName: string;
      awayTeamName: string | null;
      homeScore: number;
      awayScore: number;
      updatedAt: string;
      /** Team leagues, Phase 5 review M1: a captain's result not approved yet (a held one is not on the ticker). */
      report?: "unconfirmed";
      /** Phase 5 review m19: the score counts an official score. */
      official?: true;
    };

export type KioskLatestResultsSnapshot = KioskStageContext & {
  tournamentName: string;
  tournamentType: TournamentType;
  entries: KioskLatestResultEntry[];
  updatedAt: string;
};

/** One `StageGroup`'s crosstable: its entrants only, ranked as in the group's standings. */
export type KioskCrosstableGroup<Rows> = {
  groupId: string;
  /** `StageGroup.index`: the groups arrive in this order. */
  index: number;
  /** The persisted group label ("Gruppe A"), shown as the table's heading. */
  label: string;
  rows: Rows;
};

/** Fields of the `grouped` crosstable variant (open issues A12; added, not changed). */
type KioskGroupedCrosstableFields = {
  variant: "grouped";
  tournamentName: string;
  tournamentType: TournamentType;
  round: number | null;
  updatedAt: string;
};

export type KioskCrosstableSnapshot = KioskStageContext &
  (
  | {
      variant: "individual";
      tournamentName: string;
      tournamentType: TournamentType;
      round: number | null;
      rows: ReturnType<typeof buildCrosstableMatrix>;
      updatedAt: string;
    }
  | {
      variant: "team";
      tournamentName: string;
      tournamentType: TournamentType;
      round: number | null;
      rows: ReturnType<typeof buildTeamCrosstableMatrix>;
      /** A league division's footnotes (`loadLeagueTableNotes`, Phase 2b review finding 12); absent without any. */
      notes?: LeagueTableNote[];
      updatedAt: string;
    }
  | (KioskGroupedCrosstableFields & {
      kind: "individual";
      groups: KioskCrosstableGroup<ReturnType<typeof buildCrosstableMatrix>>[];
    })
  | (KioskGroupedCrosstableFields & {
      kind: "team";
      groups: KioskCrosstableGroup<ReturnType<typeof buildTeamCrosstableMatrix>>[];
    })
  );

export type KioskKoMatchSnapshot = {
  matchNumber: number;
  bracketSlot: number | null;
  // Chess960 GAME mode: this game's Scharnagl number (individual KO)
  chess960Sp: number | null;
  whitePlayerName: string | null;
  blackPlayerName: string | null;
  whiteTeamName: string | null;
  blackTeamName: string | null;
  result: string;
  boards: KioskPairingRowTeamBoard[];
  liveGame?: KioskLiveGameRef | null;
  /** Team knockout, Phase 5 review M1 / m19: see `KioskPairingRowTeam.report` / `official`. */
  report?: "unconfirmed" | "held";
  official?: true;
  /** Phase 6 review M1: see `KioskPairingRowTeam.lineupsHidden`. */
  lineupsHidden?: true;
};

export type KioskKoBracketSnapshot = KioskStageContext & {
  tournamentName: string;
  tournamentType: TournamentType;
  bracketFormat: string | null;
  grandFinalMode: string | null;
  chess960Mode: KioskChess960Info["mode"] | null;
  rounds: {
    roundNumber: number;
    status: string;
    // Chess960: resolved SP for this round (TOURNAMENT/ROUND modes)
    chess960Sp: number | null;
    /**
     * Structured bracket label for this round ("Viertelfinale", "Halbfinale —
     * Blitz"). Additive and optional: a classic knockout omits it and the view falls
     * back to `{t("round")} {roundNumber}`.
     */
    stageRoundLabel?: StageRoundLabelData | null;
    matches: KioskKoMatchSnapshot[];
  }[];
  /** A 1-against-1 match: its score and games, shown in place of the bracket. */
  match?: PublicMatch;
  updatedAt: string;
};

/**
 * The match day of a league division (team leagues, Phase 6 item 8): the
 * round on show with every match as its public match card (`MatchCard`,
 * src/lib/league/match-card.ts — teams, score, date / venue with the club's
 * public remark, boards with names per the lineup rule, unconfirmed / held /
 * official marks). Names, titles and ratings only: never an e-mail, birth
 * date, identity key, the director's note or who reported.
 *
 * - `matchday`: a division of a league season with a paired round;
 * - `empty`: a division without a paired round yet;
 * - `unsupported`: not a division of a league season (the kiosk page drops
 *   the view for such a tournament; the polling route still answers).
 */
export type KioskMatchDaySnapshot = KioskStageContext &
  (
  | {
      variant: "matchday";
      tournamentName: string;
      tournamentType: TournamentType;
      round: number;
      roundStatus: string;
      availableRounds: { roundNumber: number; status: string }[];
      /** The earliest date of the round's matches (ISO); null: none dated. */
      date: string | null;
      matches: MatchCard[];
      updatedAt: string;
    }
  | {
      variant: "empty";
      tournamentName: string;
      tournamentType: TournamentType;
      updatedAt: string;
    }
  | {
      variant: "unsupported";
      tournamentName: string;
      tournamentType: TournamentType;
      updatedAt: string;
    }
  );
