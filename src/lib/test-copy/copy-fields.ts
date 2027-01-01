/**
 * What a test copy with rounds carries, column by column
 * (docs/plans/arbiter-flexibility.md, Phase 6, "the copy/blank table").
 *
 * Every scalar column of every copied model has exactly one decision here, and
 * `__tests__/copy-fields.test.ts` compares the keys with Prisma's
 * `<Model>ScalarFieldEnum`, so a new column cannot slip past unnoticed: it
 * must be decided (copied, remapped or blanked) before the test passes.
 *
 * - `copy`: the value as it is. Everything a generator, a standings or
 *   tiebreak calculator, the knockout advancement or the pairing preview reads
 *   is copied, so the copy's next round is paired exactly like the original's.
 * - `remap`: the id of another copied row (player, team, stage, …).
 * - `blank`: personal or portal state that must not travel: the link to a user
 *   account, the email, the claim code, the registrant, consents, portal
 *   visits. A test copy therefore never mails a player and never appears in
 *   anyone's profile or `/me` (those surfaces also skip test copies outright).
 * - `fresh`: primary key and timestamps, written by the database.
 *
 * Pure: no database access.
 */
import { Prisma } from "@/generated/prisma/client";

export type IdSpace =
  | "tournament"
  | "player"
  | "team"
  | "subgroup"
  | "stage"
  | "stageGroup"
  | "round"
  | "teamPairing";

export type FieldPolicy =
  | { kind: "copy" }
  /** A nullable Json column: SQL NULL must be written as `Prisma.DbNull`. */
  | { kind: "copyJson" }
  | { kind: "remap"; space: IdSpace }
  /** `Round.koManualResolutions`: `[{ slotNumber, winnerId }]`, winner = player or team. */
  | { kind: "remapResolutions" }
  /** `MatchLineup.entries`: each staffed board's `playerId` remapped (squad entry ids are values). */
  | { kind: "remapLineupEntries" }
  | { kind: "blank"; value: unknown; why: string }
  | { kind: "fresh" };

const copy: FieldPolicy = { kind: "copy" };
const copyJson: FieldPolicy = { kind: "copyJson" };
const fresh: FieldPolicy = { kind: "fresh" };
const remap = (space: IdSpace): FieldPolicy => ({ kind: "remap", space });
const blank = (value: unknown, why: string): FieldPolicy => ({ kind: "blank", value, why });

const PERSONAL = "personal / portal state: a test copy is not the player's tournament";

export const PLAYER_FIELDS = {
  id: fresh,
  name: copy,
  email: blank(null, "no mail may ever reach a player from a test copy"),
  title: copy,
  ratingNational: copy,
  ratingInternational: copy,
  // The rating snapshot the engine and the tiebreaks read after round 1.
  ratingNationalAtStart: copy,
  ratingInternationalAtStart: copy,
  fideId: copy,
  nationalId: copy,
  birthDate: copy,
  federation: copy,
  sex: copy,
  club: copy,
  clubNumber: copy,
  klassenstufe: copy,
  // A test copy is for trying pairings out: the staff's notes about real
  // people stay with the real tournament, the public note too.
  publicRemark: blank(null, "a remark about a real person"),
  staffRemark: blank(null, "the staff's internal note about a real person"),
  pkz: copy,
  dwzIndex: copy,
  kFactor: copy,
  // WAM group name.
  group: copy,
  type: copy,
  startingRank: copy,
  boardNumberPair: copy,
  rankCorrection: copy,
  pointsAdd: copy,
  koBracket: copy,
  subgroupId: remap("subgroup"),
  // Withdrawn players stay withdrawn.
  active: copy,
  registeredBy: blank(Prisma.DbNull, "the registrant's name and email"),
  preferredLocale: copy,
  profileConsent: blank("NONE", PERSONAL),
  claimCode: blank(null, "claiming a test-copy row would link it to a person"),
  entryFeeStatus: copy,
  feeAmount: copy,
  feeTier: copy,
  feeMethod: copy,
  feePaidAt: copy,
  withdrawnAt: copy,
  withdrawnReason: copy,
  acceptedRulesVersion: blank(null, PERSONAL),
  acceptedPrivacyVersion: blank(null, PERSONAL),
  photoConsent: blank(false, PERSONAL),
  firstPortalVisitAt: blank(null, PERSONAL),
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: remap("tournament"),
  userId: blank(null, "no profile, /me or portal may show a test copy"),
  // Team leagues, Phase 4: the squad entry the player plays as (by value;
  // the lineup rules count a person's appearances by it).
  squadEntryId: copy,
  wamRatingBoost: copy,
} satisfies Record<keyof typeof Prisma.PlayerScalarFieldEnum, FieldPolicy>;

export const SUBGROUP_FIELDS = {
  id: fresh,
  name: copy,
  createdAt: fresh,
  tournamentId: remap("tournament"),
} satisfies Record<keyof typeof Prisma.SubgroupScalarFieldEnum, FieldPolicy>;

export const TEAM_FIELDS = {
  id: fresh,
  name: copy,
  shortName: copy,
  startingRank: copy,
  // Withdrawn teams stay withdrawn.
  active: copy,
  // Team leagues (Phase 2): the club and the team's number in it, as in the
  // original. Only test copies are written through this table: a test copy is
  // in no season and the number rule ignores it (`loadSeasonClubTeams` reads
  // real tournaments only, and a test copy's own teams only); a plain copy
  // drops the number (the copy route).
  leagueClubId: copy,
  secondLeagueClubId: copy,
  clubTeamNumber: copy,
  clubAdminsDelegated: blank(false, "a grant to the club's admins (final review B3): a copy carries no officials, so no delegation either"),
  // Phase 2b (P7): the round a withdrawn team's results stand up to.
  withdrawnAfterRound: copy,
  // Phase 3: the team's number in the Berger table.
  drawNumber: copy,
  // Phase 4: the participation confirmation, and the squad snapshot — a test
  // copy is in no season, so its lineup dialog reads the snapshot.
  participationConfirmedAt: copy,
  squadSnapshot: copyJson,
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: remap("tournament"),
} satisfies Record<keyof typeof Prisma.TeamScalarFieldEnum, FieldPolicy>;

export const TEAM_MEMBER_FIELDS = {
  id: fresh,
  boardNumber: copy,
  playerId: remap("player"),
  teamId: remap("team"),
} satisfies Record<keyof typeof Prisma.TeamMemberScalarFieldEnum, FieldPolicy>;

/**
 * A team's point deductions (`TeamPenalty`, team leagues Phase 2b): part of
 * its table, as its withdrawal round is — a copy with rounds ranks like the
 * original (review finding 14).
 */
export const TEAM_PENALTY_FIELDS = {
  id: fresh,
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: remap("tournament"),
  teamId: remap("team"),
  matchPoints: copy,
  boardPoints: copy,
  reason: copy,
  decidedOn: copy,
  fromRound: copy,
} satisfies Record<keyof typeof Prisma.TeamPenaltyScalarFieldEnum, FieldPolicy>;

export const STAGE_FIELDS = {
  id: fresh,
  index: copy,
  name: copy,
  pairingSystem: copy,
  // ACTIVE / COMPLETED as in the original: the next round is paired by the same stage.
  status: copy,
  rounds: copy,
  config: copy,
  transitionRule: copyJson,
  isPlayoff: copy,
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: remap("tournament"),
  // Patched after every stage exists (a playoff may point at a later index).
  parentStageId: remap("stage"),
} satisfies Record<keyof typeof Prisma.StageScalarFieldEnum, FieldPolicy>;

export const STAGE_GROUP_FIELDS = {
  id: fresh,
  index: copy,
  label: copy,
  stageId: remap("stage"),
} satisfies Record<keyof typeof Prisma.StageGroupScalarFieldEnum, FieldPolicy>;

export const STAGE_SLOT_FIELDS = {
  id: fresh,
  seed: copy,
  entryRank: copy,
  createdAt: fresh,
  stageId: remap("stage"),
  groupId: remap("stageGroup"),
  playerId: remap("player"),
  teamId: remap("team"),
} satisfies Record<keyof typeof Prisma.StageSlotScalarFieldEnum, FieldPolicy>;

export const ROUND_FIELDS = {
  id: fresh,
  roundNumber: copy,
  status: copy,
  wamPhase: copy,
  koBracketType: copy,
  koRoundIndex: copy,
  koTiebreakStage: copy,
  koParentRoundNumber: copy,
  koManualResolutions: { kind: "remapResolutions" },
  chess960Sp: copy,
  pairingSystem: copy,
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: remap("tournament"),
  stageId: remap("stage"),
} satisfies Record<keyof typeof Prisma.RoundScalarFieldEnum, FieldPolicy>;

export const PAIRING_FIELDS = {
  id: fresh,
  boardNumber: copy,
  result: copy,
  isManual: copy,
  koBracketSlot: copy,
  koMatchNumber: copy,
  gameFormat: copy,
  gameTimeControl: copy,
  gameWeight: copy,
  chess960Sp: copy,
  encounterResults: copyJson,
  createdAt: fresh,
  updatedAt: fresh,
  roundId: remap("round"),
  whitePlayerId: remap("player"),
  blackPlayerId: remap("player"),
} satisfies Record<keyof typeof Prisma.PairingScalarFieldEnum, FieldPolicy>;

export const TEAM_PAIRING_FIELDS = {
  id: fresh,
  homeScore: copy,
  awayScore: copy,
  isForfeit: copy,
  isManual: copy,
  matchNumber: copy,
  koBracketSlot: copy,
  koMatchNumber: copy,
  gameFormat: copy,
  gameTimeControl: copy,
  gameWeight: copy,
  // Team leagues, Phase 3: date, venue (link and snapshot), host club,
  // postponement and remarks of the match, as in the original (a test copy
  // lives on the same server: the venue and club links stay valid).
  scheduledAt: copy,
  venueId: copy,
  venueNumber: copy,
  venueName: copy,
  venueAddress: copy,
  hostClubId: copy,
  postponedFrom: copy,
  clubRemark: copy,
  directorRemark: copy,
  factsChangedAt: copy,
  // Team leagues, Phase 5: the match report's state as in the original; who
  // reported, confirmed and approved is personal state (blanked).
  reportStatus: copy,
  reportedById: blank(null, PERSONAL),
  reportedSide: copy,
  reportedAt: copy,
  reportLate: copy,
  confirmedById: blank(null, PERSONAL),
  confirmedAt: copy,
  approvedById: blank(null, PERSONAL),
  approvedAt: copy,
  // League WTO port, phase 5: scored lost by forfeit by a withdrawal.
  withdrawalForfeit: copy,
  createdAt: fresh,
  updatedAt: fresh,
  roundId: remap("round"),
  homeTeamId: remap("team"),
  awayTeamId: remap("team"),
} satisfies Record<keyof typeof Prisma.TeamPairingScalarFieldEnum, FieldPolicy>;

export const BOARD_PAIRING_FIELDS = {
  id: fresh,
  boardNumber: copy,
  result: copy,
  chess960Sp: copy,
  whiteIsHome: copy,
  // Phase 5: the director's official score of the board.
  officialResult: copy,
  // League WTO port, phase 5: written by a withdrawal (a reinstatement resets it).
  withdrawalForfeit: copy,
  teamPairingId: remap("teamPairing"),
  whitePlayerId: remap("player"),
  blackPlayerId: remap("player"),
} satisfies Record<keyof typeof Prisma.BoardPairingScalarFieldEnum, FieldPolicy>;

/**
 * A side's lineup of a league match (team leagues, Phase 4; review finding
 * m7): the copy's matches keep their lineups, so its rounds are generated,
 * filled and completed like the original's (a league match without its two
 * lineups has no boards). The submitting user is blanked (personal state).
 */
export const MATCH_LINEUP_FIELDS = {
  id: fresh,
  side: copy,
  entries: { kind: "remapLineupEntries" },
  acceptedRules: copy,
  openBlocks: copy,
  findings: copy,
  submittedById: blank(null, PERSONAL),
  submittedAt: copy,
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: remap("tournament"),
  teamPairingId: remap("teamPairing"),
} satisfies Record<keyof typeof Prisma.MatchLineupScalarFieldEnum, FieldPolicy>;

// Announced byes: the Swiss engine reads them when it pairs a round.
export const EXCLUDED_ROUND_FIELDS = {
  id: fresh,
  status: copy,
  requestedBy: copy,
  requestedAt: copy,
  note: copy,
  playerId: remap("player"),
  roundId: remap("round"),
} satisfies Record<keyof typeof Prisma.ExcludedRoundScalarFieldEnum, FieldPolicy>;

/** Every policy table, for the drift test and the docs. */
export const COPY_FIELD_TABLES = {
  Player: PLAYER_FIELDS,
  Subgroup: SUBGROUP_FIELDS,
  Team: TEAM_FIELDS,
  TeamMember: TEAM_MEMBER_FIELDS,
  TeamPenalty: TEAM_PENALTY_FIELDS,
  Stage: STAGE_FIELDS,
  StageGroup: STAGE_GROUP_FIELDS,
  StageSlot: STAGE_SLOT_FIELDS,
  Round: ROUND_FIELDS,
  Pairing: PAIRING_FIELDS,
  TeamPairing: TEAM_PAIRING_FIELDS,
  BoardPairing: BOARD_PAIRING_FIELDS,
  MatchLineup: MATCH_LINEUP_FIELDS,
  ExcludedRound: EXCLUDED_ROUND_FIELDS,
} as const;

export type IdMaps = Record<IdSpace, ReadonlyMap<string, string>>;

/** A referenced row that was not copied: the copy would point into the original. */
export class CopyReferenceError extends Error {
  constructor(space: IdSpace, id: string) {
    super(`test copy: ${space} ${id} has no copy`);
    this.name = "CopyReferenceError";
  }
}

function mapId(maps: IdMaps, space: IdSpace, id: string): string {
  const mapped = maps[space].get(id);
  if (!mapped) throw new CopyReferenceError(space, id);
  return mapped;
}

/**
 * The create data of one copied row: every column by its policy. `skip`
 * leaves remapped columns out that the caller writes later (a playoff stage's
 * `parentStageId`).
 */
export function copyRowData(
  row: Record<string, unknown>,
  table: Record<string, FieldPolicy>,
  maps: IdMaps,
  skip: readonly string[] = [],
): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const [field, policy] of Object.entries(table)) {
    if (skip.includes(field)) continue;
    const value = row[field];
    switch (policy.kind) {
      case "fresh":
        break;
      case "copy":
        data[field] = value;
        break;
      case "copyJson":
        data[field] = value === null || value === undefined ? Prisma.DbNull : value;
        break;
      case "blank":
        data[field] = policy.value;
        break;
      case "remap":
        data[field] = value === null || value === undefined ? null : mapId(maps, policy.space, value as string);
        break;
      case "remapResolutions":
        data[field] = remapResolutions(value, maps);
        break;
      case "remapLineupEntries":
        data[field] = remapLineupEntries(value, maps);
        break;
    }
  }
  return data;
}

/** `[{ slotNumber, winnerId }]` with the winners' copied ids (a player or a team). */
export function remapResolutions(raw: unknown, maps: IdMaps): unknown {
  if (raw === null || raw === undefined) return Prisma.DbNull;
  if (!Array.isArray(raw)) return raw;
  return raw.map((entry) => {
    if (entry === null || typeof entry !== "object") return entry;
    const winnerId = (entry as { winnerId?: unknown }).winnerId;
    if (typeof winnerId !== "string") return entry;
    const mapped = maps.player.get(winnerId) ?? maps.team.get(winnerId);
    if (!mapped) throw new CopyReferenceError("player", winnerId);
    return { ...entry, winnerId: mapped };
  });
}

/** A lineup's entries with the copied player ids (an entry without a player stays as it is). */
export function remapLineupEntries(raw: unknown, maps: IdMaps): unknown {
  if (!Array.isArray(raw)) return raw ?? [];
  return raw.map((entry) => {
    if (entry === null || typeof entry !== "object") return entry;
    const playerId = (entry as { playerId?: unknown }).playerId;
    if (typeof playerId !== "string") return entry;
    return { ...entry, playerId: mapId(maps, "player", playerId) };
  });
}
