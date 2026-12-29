import { uniqueId, uniqueSlug } from "../helpers/unique-id";

export class TournamentBuilder {
  private data: Record<string, unknown>;

  constructor() {
    this.data = {
      name: `E2E Tournament ${uniqueId()}`,
      type: "SWISS",
      timeControlType: "STANDARD",
      // DWZ export treats a missing time control as a hard validation error
      // (MISSING_TIME_CONTROL, like MISSING_LOCATION) — give every built
      // tournament a sensible classical default so export specs stay green.
      timeControl: "90+30",
      rounds: 5,
      sortingDisplay: "NATIONAL_RATING",
      colorForHome: "WHITE",
      pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
      pointsForRequestedBye: 0.5,
    };
  }

  swiss(): this {
    this.data.type = "SWISS";
    return this;
  }

  roundRobin(mode: string = "standard"): this {
    this.data.type = "ROUND_ROBIN";
    this.data.rrMode = mode;
    return this;
  }

  swissTeam(boardCount: number): this {
    this.data.type = "SWISS_TEAM";
    this.data.boardCount = boardCount;
    return this;
  }

  rrTeam(boardCount: number): this {
    this.data.type = "RR_TEAM";
    this.data.boardCount = boardCount;
    return this;
  }

  /** WAM (Wiener Ausgleichs-Modus): round-robin within player groups.
   *  Players must carry a `group` assignment before round generation. */
  wam(): this {
    this.data.type = "WAM";
    return this;
  }

  /** Team knockout. Single-elimination only — KNOCKOUT_TEAM +
   *  DOUBLE_ELIMINATION is rejected by the rounds route. */
  knockoutTeam(
    boardCount: number,
    opts?: {
      seedingMethod?: "BY_RATING" | "RANDOM" | "MANUAL";
      gamesPerMatch?: number;
      thirdPlaceMatch?: boolean;
    },
  ): this {
    this.data.type = "KNOCKOUT_TEAM";
    this.data.boardCount = boardCount;
    this.data.koBracketFormat = "SINGLE_ELIMINATION";
    this.data.koSeedingMethod = opts?.seedingMethod ?? "BY_RATING";
    this.data.koGamesPerMatch = opts?.gamesPerMatch ?? 1;
    this.data.koThirdPlaceMatch = opts?.thirdPlaceMatch ?? false;
    return this;
  }

  withName(name: string): this {
    this.data.name = name;
    return this;
  }

  withRounds(n: number): this {
    this.data.rounds = n;
    return this;
  }

  withLocation(location: string): this {
    this.data.location = location;
    return this;
  }

  withDates(from: string, to?: string): this {
    this.data.dateFrom = from;
    this.data.dateTo = to ?? from;
    return this;
  }

  /** Override the default time control ("90+30"). Pass `undefined` to drop
   *  the field entirely (e.g. to exercise MISSING_TIME_CONTROL guards). */
  withTimeControl(timeControl: string | undefined): this {
    if (timeControl === undefined) {
      delete this.data.timeControl;
    } else {
      this.data.timeControl = timeControl;
    }
    return this;
  }

  withEngine(engine: "BBP_PAIRINGS" | "JAVAFO"): this {
    this.data.pairingEngine = engine;
    return this;
  }

  withAcceleration(type: "NONE" | "BAKU"): this {
    this.data.accelerationType = type;
    return this;
  }

  withChess960(mode: "TOURNAMENT" | "ROUND" | "GAME" = "ROUND", sp?: number): this {
    this.data.chess960 = true;
    this.data.chess960Mode = mode;
    if (sp !== undefined) this.data.chess960Sp = sp;
    return this;
  }

  withClubProtection(): this {
    this.data.clubProtection = true;
    return this;
  }

  withInitialColor(color: "AUTO" | "WHITE" | "BLACK"): this {
    this.data.initialColor = color;
    return this;
  }

  withScoring(
    method: "GAME_POINTS_1_HALF_0" | "MATCH_POINTS_2_1_0" | "GAME_POINTS_3_1_0"
  ): this {
    this.data.pairingsAccordingTo = method;
    return this;
  }

  withByePoints(points: number): this {
    this.data.pointsForBye = points;
    return this;
  }

  withRrSortOrder(order: "rank" | "rating" | "random"): this {
    this.data.rrSortOrder = order;
    return this;
  }

  withReplays(n: number): this {
    this.data.replays = n;
    return this;
  }

  withPublicSlug(slug?: string): this {
    this.data.publicSlug = slug || uniqueSlug();
    return this;
  }

  withRegistration(open: boolean = true, deadline?: string): this {
    this.data.registrationOpen = open;
    if (deadline) this.data.registrationDeadline = deadline;
    return this;
  }

  /** Team tournaments only: let captains submit whole teams via the public
   *  register page. Server routes additionally require registrationOpen. */
  withTeamRegistration(allow: boolean = true): this {
    this.data.allowTeamRegistration = allow;
    return this;
  }

  withCheckIn(): this {
    this.data.checkInEnabled = true;
    return this;
  }

  withResultEntryMode(
    mode: "ARBITER_APPROVE" | "BOTH_CONFIRM" | "DIRECT_SUBMIT"
  ): this {
    this.data.resultEntryMode = mode;
    return this;
  }

  knockout(opts?: {
    bracketFormat?: "SINGLE_ELIMINATION" | "DOUBLE_ELIMINATION";
    seedingMethod?: "BY_RATING" | "RANDOM" | "MANUAL";
    gamesPerMatch?: number;
    thirdPlaceMatch?: boolean;
    grandFinalMode?: "SINGLE_FINAL" | "BRACKET_RESET";
  }): this {
    this.data.type = "KNOCKOUT";
    this.data.koBracketFormat = opts?.bracketFormat ?? "SINGLE_ELIMINATION";
    this.data.koSeedingMethod = opts?.seedingMethod ?? "BY_RATING";
    this.data.koGamesPerMatch = opts?.gamesPerMatch ?? 1;
    this.data.koThirdPlaceMatch = opts?.thirdPlaceMatch ?? false;
    if (opts?.grandFinalMode) {
      this.data.koGrandFinalMode = opts.grandFinalMode;
    }
    return this;
  }

  published(): this {
    return this.withPublicSlug();
  }

  /** Marks the tournament as FIDE-rated and pins which FIDE flavour it uses.
   *  Drives the Update-Ratings dialog filter and the add-player picker's
   *  default `typeFilter` (`docs/plans/rapid-blitz-fide-rating-lists.md`,
   *  `docs/plans/player-search-merge-and-fide-type-aware-picker.md`). */
  withFideRating(
    type: "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ",
  ): this {
    this.data.ratedFide = true;
    this.data.fideRatingType = type;
    if (type === "FIDE_RAPID") this.data.timeControlType = "RAPID";
    if (type === "FIDE_BLITZ") this.data.timeControlType = "BLITZ";
    return this;
  }

  withHostPlayer(playerId: string): this {
    this.data.rrHostPlayerId = playerId;
    return this;
  }

  build(): Record<string, unknown> {
    return { ...this.data };
  }
}
