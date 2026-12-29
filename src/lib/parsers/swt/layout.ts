/**
 * The `.SWT` bytes the decoder does not read but the exporter writes: the
 * header's derived counts, the cached totals of the records and cards, and
 * the text areas a template must empty. Each offset is pinned by the byte
 * study of `LAYOUT.md` (28 individual files + the one team file); the
 * decoded fields stay in `decode.ts` (`OFF`, `RECORD_WIDTH`).
 */
import type { TextSlot } from "./decode";

/** Header bytes derived from the tournament data (besides `OFF.rounds` … `OFF.entries`, `OFF.roundRobinFlag`). */
export const HEADER_DERIVED = {
  /** u16: players not withdrawn (the bye dummy not counted). 29 / 29 files. */
  activePlayers: 1330,
  /** u16, team files: the team count again (18 = 18 in the one sample; meaning "active teams" not proven). */
  teamsAgain: 1334,
  /** u16 per round (round r at `+ 2·(r − 1)`): the pairings of that round — games plus byes, or team matches. 29 / 29. */
  pairingsPerRound: 3894,
  /** End of the per-round array (800 rounds of room); from @5494 on, bytes constant in 29 / 29 files follow. */
  pairingsPerRoundEnd: 5494,
  /** u16 copied into every player and team record (`RECORD_CACHE.headerCopy`); 964 / 1004 / 1002 seen, meaning unproven. */
  recordCopySource: 609,
} as const;

/**
 * Text areas of the header the decoder does not read (print header lines
 * 2 / 3 — 61 bytes: @568 holds 2 in 29 / 29 files —, the text part of the
 * 100 entries of 57 bytes from @5536 — round-robin files keep group names
 * there —, and a block of person / licence names from @11786). A template
 * empties them. The 57-byte block at @11236 is not text (a "8" and 255 in
 * 29 / 29 files) and stays.
 */
export const HEADER_UNREAD_TEXT: readonly TextSlot[] = [
  { at: 376, width: 61 },
  { at: 507, width: 61 },
  ...Array.from({ length: 100 }, (_, k) => ({ at: 5536 + 57 * k + 1, width: 56 })),
  { at: 11786, width: 12048 - 11786 },
];

/** Player-record caches (offsets within the 655-byte record). */
export const RECORD_CACHE = {
  /** u16: the entry number (1-based, the dummy included). 264 / 264 individual + 87 / 87 team records. */
  entryNumber: 217,
  /** u16: the entry number again, 0 for the dummy. 212 / 212 individual; the team file holds an unexplained permutation. */
  entryNumberAgain: 219,
  /** u16: the final rank (9999 for the dummy). Individual files: by the rule of `LAYOUT.md`. */
  rank: 221,
  /** u16: the shared place (equal to the rank unless a tie is not broken; 0 for the dummy). */
  place: 223,
  /** u16: rounds with a card (colour ≠ 0). */
  roundsPaired: 225,
  /** u16 each: wins, draws, losses among the cards with a colour. */
  wins: 227,
  draws: 229,
  losses: 231,
  /** i16, Swiss: the signed run of the last colour (white +, black −) before the player's last paired round. */
  colourRun: 251,
  /** u8, Swiss: the score group (1 = highest) at the pairing of the player's last paired round. */
  scoreGroup: 254,
  /** i16, Swiss: whites − blacks over the games before the player's last paired round. */
  colourDifference: 256,
  /** u8, team records: the rounds the colour data covers (6 of 7 in the sample). */
  teamColourRounds: 258,
  /** i16, Swiss: the colour preference (±4 / ±3 absolute, ±2 strong, ±1 mild; + = white). */
  colourPreference: 262,
  /** u16: a copy of header u16 @609. */
  headerCopy: 266,
  /** u8: a withdrawn player's last paired round (0 otherwise). */
  withdrawnAfter: 268,
  /** u16: points × 2 (team records: match points × 2). */
  points2: 292,
  /** i32: Swiss Buchholz × 2; round robin: the direct-encounter score × 2 among equal scores (−1 without a tie); team records: board points × 2. */
  tiebreak1: 296,
  /** i32: Swiss sum of the opponents' Buchholz × 2 (0 in round robins); team records: the opponents' match points × 4 (18 / 18). */
  tiebreak2: 300,
  /** u16: 2 × rounds paired − points × 2 (team records: 4 × matches − match points × 2). */
  pointsLost2: 308,
} as const;

/** Player-record fields of team files besides `OFF.record.teamNumber` / `teamPosition`. */
export const TEAM_PLAYER_CACHE = {
  /** i16: rounds paired without a card for the player (78 / 78 outside the one match stored without colours). */
  roundsWithoutCard: 173,
  /** u16: the roster place again (86 / 87 in the sample; the one exception is a member added late). */
  positionAgain: 205,
  /** u16: record i holds the entry number at place i of the entries in team order (team, roster place). 87 / 87. */
  byTeam: 209,
} as const;

/** Team-record fields besides `OFF.teamRecord` (decoded). */
export const TEAM_RECORD_CACHE = {
  /** u16 = 1 in all 18 records. */
  one203: 203,
  one205: 205,
  /** u16: the team number again. */
  numberAgain: 215,
  /** u16: 2000 + the team number. */
  code: 217,
  numberAgain2: 219,
  /** u16: 2 × boards × matches − board points × 2. 18 / 18. */
  boardPointsLost2: 312,
} as const;

/** Card caches (offsets within the 19-byte card). */
export const CARD_CACHE = {
  /** i16: minus the rank after this round (0 = not computed; SwissChess writes it only when a ranking was computed). */
  rank: 0,
  /** u8: individual Swiss float marks: 0x20 down (a higher score, a bye, a forfeit win), 0x10 up; team cards add 0x01. */
  float: 17,
} as const;

/** Record bytes the exporter computes (offset, width): a template leaves them 0. */
export const RECORD_DERIVED_BYTES: readonly TextSlot[] = [
  { at: 173, width: 2 },
  { at: 201, width: 32 },
  { at: 251, width: 2 },
  { at: 254, width: 1 },
  { at: 256, width: 3 },
  { at: 262, width: 2 },
  { at: 266, width: 3 },
  { at: 292, width: 2 },
  { at: 296, width: 8 },
  { at: 308, width: 2 },
  { at: 312, width: 2 },
];

/**
 * Header bytes excluded from the round-robin patch although the 23 round-robin
 * files share them: window geometry and timestamps, which agree only because
 * those files were made in one sitting.
 */
export const HEADER_UI_STATE: readonly TextSlot[] = [
  { at: 700, width: 90 },
  { at: 12218, width: 50 },
];
