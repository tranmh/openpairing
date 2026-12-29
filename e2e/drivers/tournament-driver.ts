// ── Shared types ──

export interface TournamentData {
  id: string;
  name: string;
  type: string;
  status: string;
  rounds: number;
  [key: string]: unknown;
}

export interface PlayerData {
  id: string;
  name: string;
  startingRank: number;
  ratingNational: number;
  ratingInternational: number;
  email?: string | null;
  group?: string | null;
  active?: boolean;
  [key: string]: unknown;
}

export interface TeamData {
  id: string;
  name: string;
  shortName?: string;
  startingRank: number;
  members: { playerId: string; boardNumber: number }[];
}

export interface MemberAssignment {
  playerId: string;
  boardNumber: number;
}

export interface PairingData {
  id: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  whitePlayer?: { id: string; name: string };
  blackPlayer?: { id: string; name: string } | null;
  [key: string]: unknown;
}

export interface TeamPairingData {
  id: string;
  homeTeam: { id: string; name: string };
  awayTeam: { id: string; name: string } | null;
  boardPairings: BoardPairingData[];
  [key: string]: unknown;
}

export interface BoardPairingData {
  id: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  whitePlayer?: { id: string; name: string };
  blackPlayer?: { id: string; name: string } | null;
}

export interface RoundData {
  id: string;
  roundNumber: number;
  status: string;
  pairings?: PairingData[];
  teamPairings?: TeamPairingData[];
  koBracketType?: string | null;
}

export interface StandingEntry {
  rank: number;
  playerId?: string;
  teamId?: string;
  name: string;
  score: number;
  tiebreaks: Record<string, number>;
  [key: string]: unknown;
}

export interface ResultEntry {
  pairingId: string;
  result: string;
}

export interface BoardResultEntry {
  boardPairingId: string;
  result: string;
}

export interface PairingEdits {
  updates?: {
    pairingId: string;
    whitePlayerId: string;
    blackPlayerId: string | null;
    boardNumber: number;
  }[];
  deletions?: string[];
  additions?: {
    whitePlayerId: string;
    blackPlayerId: string | null;
    boardNumber: number;
  }[];
}

export interface TiebreakEntry {
  type: string;
  priority: number;
  parameters?: Record<string, unknown>;
}

export interface CategoryEntry {
  type: string;
  name: string;
  maxValue: number;
  priority: number;
}

export interface SubgroupData {
  id: string;
  name: string;
  players?: { id: string; name: string; startingRank: number }[];
}

export interface ForbiddenPairEntry {
  player1Id: string;
  player2Id: string;
}

export interface PrizeEntry {
  place: number;
  amount: number;
}

export interface RegistrationData {
  id: string;
  email: string;
  status: string;
  playerData: Record<string, unknown>;
  playerId?: string | null;
  [key: string]: unknown;
}

export interface TeamRegistrationData {
  id: string;
  email: string;
  status: string;
  teamData: Record<string, unknown>;
  teamId?: string | null;
  rejectionNote?: string | null;
  [key: string]: unknown;
}

export interface CheckInPlayer {
  id: string;
  name: string;
  startingRank: number;
  checkedIn: boolean;
  checkInMethod: string | null;
  checkedAt: string | null;
}

export interface ResultSubmissionData {
  id: string;
  pairingId: string;
  claimedResult: string;
  status: string;
  submittedByEmail: string;
  submittedForPlayerId: string;
  [key: string]: unknown;
}

// ── Strategy interface ──

export interface TournamentDriver {
  // Auth
  registerUser(
    name: string,
    email: string,
    password: string
  ): Promise<void>;
  login(email: string, password: string): Promise<void>;

  // Tournament CRUD
  createTournament(
    config: Record<string, unknown>
  ): Promise<TournamentData>;
  getTournament(id: string): Promise<TournamentData>;
  updateTournament(
    id: string,
    updates: Record<string, unknown>
  ): Promise<TournamentData>;
  deleteTournament(id: string): Promise<void>;

  // Players
  addPlayer(
    tid: string,
    player: Record<string, unknown>
  ): Promise<PlayerData>;
  addPlayersBulk(
    tid: string,
    players: Record<string, unknown>[]
  ): Promise<{ imported: number }>;
  getPlayers(tid: string): Promise<PlayerData[]>;
  updatePlayer(
    tid: string,
    pid: string,
    updates: Record<string, unknown>
  ): Promise<PlayerData>;
  deletePlayer(tid: string, pid: string): Promise<void>;
  resortPlayers(
    tid: string,
    opts?: { confirmSlug?: string },
  ): Promise<{ ok: boolean; status: number; error?: string }>;

  // Teams
  createTeam(
    tid: string,
    data: { name: string; shortName?: string }
  ): Promise<TeamData>;
  getTeams(tid: string): Promise<TeamData[]>;
  updateTeam(
    tid: string,
    teamId: string,
    data: Record<string, unknown>
  ): Promise<TeamData>;
  deleteTeam(tid: string, teamId: string): Promise<void>;
  assignMembers(
    tid: string,
    teamId: string,
    members: MemberAssignment[]
  ): Promise<TeamData>;
  sortTeams(tid: string): Promise<void>;

  // Rounds & Pairings
  generateRound(tid: string): Promise<RoundData>;
  getRound(tid: string, roundNumber: number): Promise<RoundData>;
  deleteRound(tid: string, roundNumber: number): Promise<void>;
  getPairings(tid: string, roundNumber: number): Promise<PairingData[]>;
  editPairings(
    tid: string,
    roundNumber: number,
    edits: PairingEdits
  ): Promise<RoundData>;
  setExclusions(
    tid: string,
    roundNumber: number,
    playerIds: string[]
  ): Promise<void>;
  submitResults(
    tid: string,
    roundNumber: number,
    results: ResultEntry[]
  ): Promise<RoundData>;
  submitBoardResults(
    tid: string,
    roundNumber: number,
    results: BoardResultEntry[]
  ): Promise<RoundData>;

  // Config
  setTiebreaks(tid: string, tiebreaks: TiebreakEntry[]): Promise<unknown>;
  getTiebreaks(tid: string): Promise<unknown[]>;
  setCategories(tid: string, categories: CategoryEntry[]): Promise<unknown>;
  getCategories(tid: string): Promise<unknown[]>;
  setForbiddenPairs(
    tid: string,
    pairs: ForbiddenPairEntry[]
  ): Promise<unknown>;
  getForbiddenPairs(tid: string): Promise<unknown[]>;
  setPrizes(tid: string, prizes: PrizeEntry[]): Promise<unknown>;
  getPrizes(tid: string): Promise<unknown[]>;

  // Swiss subgroups (soft pairing preference for point-tied players)
  createSubgroup(tid: string, name: string): Promise<SubgroupData>;
  getSubgroups(tid: string): Promise<SubgroupData[]>;
  renameSubgroup(
    tid: string,
    subgroupId: string,
    name: string
  ): Promise<SubgroupData>;
  deleteSubgroup(tid: string, subgroupId: string): Promise<void>;
  setSubgroupMembers(
    tid: string,
    subgroupId: string,
    playerIds: string[]
  ): Promise<SubgroupData>;

  // Standings
  getStandings(tid: string, round?: number): Promise<StandingEntry[]>;

  // Export
  exportBackup(tid: string): Promise<Record<string, unknown>>;
  importBackup(backup: Record<string, unknown>): Promise<{ id: string }>;
  exportTrf(tid: string): Promise<string>;
  exportDwz(tid: string): Promise<string>;
  /**
   * GET …/export/swt (SwissChess .SWT; a zip of all groups for a WAM without
   * `group`). Throws on a non-2xx answer; `rawRequest` for the 4xx contract.
   */
  exportSwt(
    tid: string,
    opts?: { stageId?: string; group?: string }
  ): Promise<{ bytes: Buffer; contentType: string; filename: string | null }>;

  // Operations
  copyTournament(tid: string): Promise<{ id: string }>;
  /** @deprecated All tournaments are now public. Kept as no-op for backward compatibility. */
  publishTournament(tid: string, isPublished: boolean): Promise<unknown>;
  autoAssignGroups(
    tid: string
  ): Promise<{ groupA: number; groupB: number }>;

  // Registration (arbiter side)
  getRegistrations(
    tid: string,
    status?: string
  ): Promise<RegistrationData[]>;
  approveRegistration(
    tid: string,
    regId: string
  ): Promise<{ status: string; playerId: string }>;
  rejectRegistration(
    tid: string,
    regId: string,
    note?: string
  ): Promise<{ status: string }>;
  bulkRegistrationAction(
    tid: string,
    ids: string[],
    status: string,
    note?: string
  ): Promise<{ processed: number }>;

  // Team registration (arbiter side — captain-submitted whole teams)
  getTeamRegistrations(
    tid: string,
    status?: string
  ): Promise<TeamRegistrationData[]>;
  approveTeamRegistration(
    tid: string,
    regId: string
  ): Promise<{ status: string; teamId: string }>;
  rejectTeamRegistration(
    tid: string,
    regId: string,
    note?: string
  ): Promise<{ status: string }>;

  // Check-in (arbiter side)
  getCheckIns(
    tid: string
  ): Promise<{ players: CheckInPlayer[]; total: number; checkedIn: number }>;
  manualCheckIn(tid: string, playerId: string): Promise<unknown>;
  scanCheckIn(
    tid: string,
    playerId: string,
    signature?: string
  ): Promise<unknown>;
  markAbsent(tid: string): Promise<{ markedInactive: number }>;

  // Result submissions (arbiter side)
  getResultSubmissions(
    tid: string,
    roundNumber?: number
  ): Promise<ResultSubmissionData[]>;
  approveResultSubmission(
    tid: string,
    submissionId: string
  ): Promise<unknown>;
  overrideResultSubmission(
    tid: string,
    submissionId: string,
    result: string
  ): Promise<unknown>;

  // Raw request (for error-case testing)
  rawRequest(
    method: string,
    path: string,
    data?: unknown
  ): Promise<{ status: number; body: unknown; headers: Record<string, string> }>;
}
