/**
 * The `.SWT` writer: a file model (`SwtWriteFile`, the decoder's view of a
 * file) → its bytes, on top of the templates of `./swt-templates/`. Writes
 * every field the decoder reads (`src/lib/parsers/swt/decode.ts`) and the
 * caches the byte study proved (`src/lib/parsers/swt/layout.ts`,
 * `LAYOUT.md`): counts, ranks, Buchholz, colour data, float marks. Bytes
 * whose meaning is not proven keep the template's value. Pure.
 */
import {
  CARD_SIZE,
  HEADER_SIZE,
  OFF,
  RECORD_MEMBER_NUMBER_COPY,
  RECORD_SIZE,
  RECORD_WIDTH,
  TEAM_NAME_WIDTH,
  TEAM_OPPONENT_BASE,
  expectedSize,
  type TextSlot,
} from "@/lib/parsers/swt/decode";
import { putI16, putI32, putU16, writeTextLossy } from "@/lib/parsers/swt/encode";
import { CARD_CACHE, HEADER_DERIVED, RECORD_CACHE, TEAM_PLAYER_CACHE, TEAM_RECORD_CACHE } from "@/lib/parsers/swt/layout";
import { expandSparse } from "./swt-templates/sparse";
import {
  INDIVIDUAL_HEADER,
  INDIVIDUAL_RECORD,
  ROUND_ROBIN_PATCH,
  TEAM_HEADER,
  TEAM_PLAYER_RECORD,
  TEAM_RECORD,
} from "./swt-templates/data";

/** One pairing card, as the decoder reads it (`SwtCard`); `result` on the 3 / 2 / 1 scale. */
export interface SwtWriteCard {
  /** 0 none, 1 white, 3 black, 2 / 4 white / black of a forfeit. */
  colour: number;
  /** Entry number (1-based), 0 = none. */
  opponent: number;
  /** 3 win, 2 draw, 1 loss, 0 none — the team scale (15 / 10 / 5) is applied on write. */
  result: number;
  /** Board (individual) or the match's table (team). */
  board: number;
  noGame: boolean;
  /** Team files: the line-up place. */
  lineup?: number;
}

export interface SwtWriteEntry {
  /** The bye dummy "spielfrei". */
  dummy: boolean;
  name: string;
  club: string;
  elo: string;
  dwz: string;
  federation: string;
  /** The birth slot's text: "YYYY" (blank padded on write), "DD.MM.YYYY" or "". */
  birth: string;
  sex: "M" | "W" | null;
  withdrawn: boolean;
  zps: string;
  memberNumber: string;
  fideId: string;
  dsbId: string;
  cards: SwtWriteCard[];
  /** Team files: team number (1-based) and roster place. */
  team?: { number: number; position: number };
}

export interface SwtWriteTeamCard {
  /** 0 not paired, 1 home, 3 away. */
  colour: number;
  /** The opponent's team number (1-based), 0 = none (a bye). Written as `TEAM_OPPONENT_BASE` + n. */
  opponent: number;
  table: number;
}

export interface SwtWriteTeam {
  name: string;
  cards: SwtWriteTeamCard[];
}

export interface SwtWriteFile {
  kind: "individual" | "team";
  roundRobin: boolean;
  rounds: number;
  roundsPlayed: number;
  roundsPaired: number;
  header: {
    title: string;
    shortTitle: string;
    place: string;
    chiefArbiter: string;
    deputyArbiter: string;
    timeControl: string;
    timeControlExtra: string;
    startDate: string;
    endDate: string;
    federation: string;
  };
  entries: SwtWriteEntry[];
  /** Team files only. */
  teams: SwtWriteTeam[];
  boardsPerTeam: number;
}

/** A text the writer had to change: folded characters or cut at the slot. */
export interface SwtTextChange {
  /** "title", "player 3 name", "team 2 name", … */
  field: string;
  folded: boolean;
  truncated: boolean;
}

const POINTS2 = [0, 0, 1, 2];
const TEAM_SCALE = 5;

/** Two points per win, one per draw (the cards' 3 / 2 / 1 scale). */
function points2(result: number): number {
  return POINTS2[result] ?? 0;
}

function isForfeitCard(c: SwtWriteCard): boolean {
  return c.colour === 2 || c.colour === 4 || c.noGame;
}

function isWhite(c: SwtWriteCard): boolean {
  return c.colour === 1 || c.colour === 2;
}

/**
 * The file's bytes and the texts it had to change. Throws only on a model
 * the layout cannot hold (checked by the caller beforehand).
 */
export function writeSwt(file: SwtWriteFile): { bytes: Uint8Array; textChanges: SwtTextChange[] } {
  const team = file.kind === "team";
  const n = file.entries.length;
  const t = file.teams.length;
  const R = file.rounds;
  const buf = new Uint8Array(expectedSize(n, R, t));
  const changes: SwtTextChange[] = [];
  const text = (at: number, width: number, value: string, field: string) => {
    const w = writeTextLossy(buf, at, width, value);
    if (w.folded || w.truncated) changes.push({ field, ...w });
  };

  // ---------------------------------------------------------------- header
  buf.set(expandSparse(team ? TEAM_HEADER : INDIVIDUAL_HEADER), 0);
  if (!team && file.roundRobin) for (const [o, v] of ROUND_ROBIN_PATCH) buf[o] = v;
  putU16(buf, OFF.rounds, R);
  putU16(buf, OFF.roundsPlayed, file.roundsPlayed);
  putU16(buf, OFF.roundsPaired, file.roundsPaired);
  putU16(buf, OFF.entries, n);
  buf[OFF.roundRobinFlag] = file.roundRobin ? 1 : 0;
  if (team) {
    putU16(buf, OFF.teams, t);
    putU16(buf, HEADER_DERIVED.teamsAgain, t);
    putU16(buf, OFF.boardsPerTeam, file.boardsPerTeam);
  }
  putU16(buf, HEADER_DERIVED.activePlayers, file.entries.filter((e) => !e.dummy && !e.withdrawn).length);
  const H = OFF.header;
  const h = file.header;
  const slot = (s: TextSlot, value: string, field: string) => text(s.at, s.width, value, field);
  slot(H.title, h.title, "title");
  slot(H.shortTitle, h.shortTitle, "shortTitle");
  slot(H.place, h.place, "place");
  slot(H.chiefArbiter, h.chiefArbiter, "chiefArbiter");
  slot(H.deputyArbiter, h.deputyArbiter, "deputyArbiter");
  slot(H.timeControl, h.timeControl, "timeControl");
  slot(H.timeControlExtra, h.timeControlExtra, "timeControl");
  slot(H.startDate, h.startDate, "startDate");
  slot(H.endDate, h.endDate, "endDate");
  slot(H.federation, h.federation, "federation");
  for (let r = 0; r < file.roundsPaired; r++) {
    const pairings = team
      ? file.teams.filter((tm) => tm.cards[r].colour !== 0).length - file.teams.filter((tm) => tm.cards[r].colour !== 0 && tm.cards[r].opponent !== 0).length / 2
      : file.entries.filter((e) => e.cards[r].colour !== 0).length / 2;
    putU16(buf, HEADER_DERIVED.pairingsPerRound + 2 * r, Math.ceil(pairings));
  }
  const headerCopy = buf[HEADER_DERIVED.recordCopySource] | (buf[HEADER_DERIVED.recordCopySource + 1] << 8);

  // ----------------------------------------------------------- statistics
  const stats = entryStats(file);
  const teamStats = team ? teamStatsOf(file) : [];
  // Card @0: minus the rank after the round, for every completed round
  // (SwissChess fills it when it computes a ranking: individual player cards
  // and team cards; team-file player cards keep 0).
  const after = Array.from({ length: file.roundsPlayed }, (_, r) => truncated(file, r + 1));
  const playerRankCache = after.map((f) => (team ? null : entryStats(f)));
  const teamRankCache = after.map((f) => (team ? teamStatsOf(f) : []));
  const playerRank = (i: number, r: number) =>
    r >= after.length || file.entries[i].dummy ? 0 : (playerRankCache[r]?.entries[i].rank ?? 0);
  const teamRank = (i: number, r: number) => (r >= after.length ? 0 : teamRankCache[r][i].rank);

  // ----------------------------------------------------------------- cards
  const scale = team ? TEAM_SCALE : 1;
  file.entries.forEach((e, i) => {
    e.cards.forEach((c, r) => {
      const at = HEADER_SIZE + (i * R + r) * CARD_SIZE;
      buf[at + OFF.card.colour] = c.colour;
      putU16(buf, at + OFF.card.opponent, c.opponent);
      buf[at + OFF.card.result] = c.result * scale;
      putU16(buf, at + OFF.card.board, c.board);
      if (c.noGame) buf[at + OFF.card.noGame] = 2;
      if (team) buf[at + OFF.card.lineup] = c.lineup ?? 0;
      else buf[at + CARD_CACHE.float] = stats.float[i][r];
      const rank = playerRank(i, r);
      if (rank > 0) putI16(buf, at + CARD_CACHE.rank, -rank);
    });
  });
  const teamCardsStart = HEADER_SIZE + n * R * CARD_SIZE;
  file.teams.forEach((tm, i) => {
    tm.cards.forEach((c, r) => {
      const at = teamCardsStart + (i * R + r) * CARD_SIZE;
      const rank = teamRank(i, r);
      if (rank > 0) putI16(buf, at + CARD_CACHE.rank, -rank);
      if (c.colour === 0) return;
      buf[at + OFF.teamCard.colour] = c.colour;
      putU16(buf, at + OFF.teamCard.opponent, c.opponent === 0 ? 0 : TEAM_OPPONENT_BASE + c.opponent);
      putU16(buf, at + OFF.teamCard.table, c.table);
      buf[at + CARD_CACHE.float] = teamStats[i].float[r];
    });
  });

  // --------------------------------------------------------------- records
  const recordsStart = teamCardsStart + t * R * CARD_SIZE;
  const playerTemplate = expandSparse(team ? TEAM_PLAYER_RECORD : INDIVIDUAL_RECORD);
  // Team files: the entries in team order (team, roster place) — record i
  // holds the entry number at place i of that list; a team record's first
  // player indexes it.
  const byTeam = team
    ? file.entries
        .map((e, i) => ({ e, i }))
        .sort((a, b) => a.e.team!.number - b.e.team!.number || a.e.team!.position - b.e.team!.position || a.i - b.i)
        .map((x) => x.i + 1)
    : [];
  const R_ = OFF.record;
  const W = RECORD_WIDTH;
  file.entries.forEach((e, i) => {
    const rec = recordsStart + i * RECORD_SIZE;
    buf.set(playerTemplate, rec);
    const label = e.dummy ? "bye entry" : `player ${i + 1}`;
    const put = (key: keyof typeof W, value: string) => text(rec + R_[key], W[key], value, `${label} ${key}`);
    put("name", e.name);
    putU16(buf, rec + RECORD_CACHE.entryNumber, i + 1);
    putU16(buf, rec + RECORD_CACHE.headerCopy, headerCopy);
    buf.fill(0x20, rec + R_.birthYear, rec + R_.birthYear + 10);
    buf.fill(0x20, rec + R_.attributes, rec + R_.attributes + W.attributes);
    if (e.dummy) {
      buf[rec + R_.attributes + 5] = "f".charCodeAt(0);
      putU16(buf, rec + RECORD_CACHE.rank, 9999);
      return;
    }
    put("club", e.club);
    put("elo", e.elo);
    put("dwz", e.dwz);
    put("federation", e.federation);
    if (e.birth) {
      const birth = /^\d{4}$/.test(e.birth) ? e.birth.padEnd(10, " ") : e.birth;
      text(rec + R_.birthYear, W.birthYear, birth, `${label} birth`);
    }
    put("zps", e.zps);
    put("memberNumber", e.memberNumber);
    text(rec + RECORD_MEMBER_NUMBER_COPY, W.memberNumber, e.memberNumber, `${label} memberNumber`);
    put("fideId", e.fideId);
    put("dsbId", e.dsbId);
    const sex = e.sex ? e.sex.charCodeAt(0) : 0x20;
    if (e.withdrawn) {
      buf[rec + R_.attributes] = "*".charCodeAt(0);
      buf[rec + R_.withdrawnMark] = "X".charCodeAt(0);
      buf[rec + R_.sexWhenWithdrawn] = sex;
    } else {
      buf[rec + R_.attributes] = sex;
    }
    if (e.team) {
      putU16(buf, rec + R_.teamNumber, e.team.number);
      putU16(buf, rec + R_.teamPosition, e.team.position);
      putU16(buf, rec + TEAM_PLAYER_CACHE.positionAgain, e.team.position);
      putU16(buf, rec + TEAM_PLAYER_CACHE.byTeam, byTeam[i]);
    }
    const s = stats.entries[i];
    putU16(buf, rec + RECORD_CACHE.entryNumberAgain, i + 1);
    putU16(buf, rec + RECORD_CACHE.rank, s.rank);
    putU16(buf, rec + RECORD_CACHE.place, s.place);
    putU16(buf, rec + RECORD_CACHE.roundsPaired, s.paired);
    putU16(buf, rec + RECORD_CACHE.wins, s.wins);
    putU16(buf, rec + RECORD_CACHE.draws, s.draws);
    putU16(buf, rec + RECORD_CACHE.losses, s.losses);
    putU16(buf, rec + RECORD_CACHE.points2, s.points2);
    putU16(buf, rec + RECORD_CACHE.pointsLost2, 2 * s.paired - s.points2);
    if (e.withdrawn) buf[rec + RECORD_CACHE.withdrawnAfter] = s.lastPaired;
    if (team) {
      putI16(buf, rec + TEAM_PLAYER_CACHE.roundsWithoutCard, file.roundsPaired - s.paired);
      putI32(buf, rec + RECORD_CACHE.tiebreak1, s.buchholz2);
      putI32(buf, rec + RECORD_CACHE.tiebreak2, s.sumBuchholz2);
    } else if (!file.roundRobin) {
      putI16(buf, rec + RECORD_CACHE.colourRun, s.colourRun);
      buf[rec + RECORD_CACHE.scoreGroup] = s.scoreGroup;
      putI16(buf, rec + RECORD_CACHE.colourDifference, s.colourDifference);
      putI16(buf, rec + RECORD_CACHE.colourPreference, s.colourPreference);
      putI32(buf, rec + RECORD_CACHE.tiebreak1, s.buchholz2);
      putI32(buf, rec + RECORD_CACHE.tiebreak2, s.sumBuchholz2);
    } else {
      putI32(buf, rec + RECORD_CACHE.tiebreak1, s.directEncounter2);
    }
  });

  const teamRecordsStart = recordsStart + n * RECORD_SIZE;
  const teamTemplate = expandSparse(TEAM_RECORD);
  let first = 0;
  file.teams.forEach((tm, i) => {
    const rec = teamRecordsStart + i * RECORD_SIZE;
    buf.set(teamTemplate, rec);
    text(rec + OFF.teamRecord.name, TEAM_NAME_WIDTH, tm.name, `team ${i + 1} name`);
    const count = file.entries.filter((e) => e.team?.number === i + 1).length;
    const s = teamStats[i];
    putU16(buf, rec + OFF.teamRecord.number, i + 1);
    putU16(buf, rec + TEAM_RECORD_CACHE.one203, 1);
    putU16(buf, rec + TEAM_RECORD_CACHE.one205, 1);
    putU16(buf, rec + OFF.teamRecord.firstPlayer, first);
    putU16(buf, rec + OFF.teamRecord.playerCount, count);
    putU16(buf, rec + TEAM_RECORD_CACHE.numberAgain, i + 1);
    putU16(buf, rec + TEAM_RECORD_CACHE.code, 2000 + i + 1);
    putU16(buf, rec + TEAM_RECORD_CACHE.numberAgain2, i + 1);
    putU16(buf, rec + RECORD_CACHE.rank, s.rank);
    putU16(buf, rec + RECORD_CACHE.place, s.place);
    putU16(buf, rec + RECORD_CACHE.roundsPaired, s.matches);
    putU16(buf, rec + RECORD_CACHE.wins, s.wins);
    putU16(buf, rec + RECORD_CACHE.draws, s.draws);
    putU16(buf, rec + RECORD_CACHE.losses, s.losses);
    putI16(buf, rec + RECORD_CACHE.colourRun, s.colourRun);
    putI16(buf, rec + RECORD_CACHE.colourDifference, s.colourDifference);
    buf[rec + RECORD_CACHE.teamColourRounds] = s.colourRounds;
    putI16(buf, rec + RECORD_CACHE.colourPreference, s.colourPreference);
    putU16(buf, rec + RECORD_CACHE.headerCopy, headerCopy);
    putU16(buf, rec + RECORD_CACHE.points2, s.matchPoints2);
    putI32(buf, rec + RECORD_CACHE.tiebreak1, s.boardPoints2);
    putI32(buf, rec + RECORD_CACHE.tiebreak2, 2 * s.sumOpponents2);
    putU16(buf, rec + RECORD_CACHE.pointsLost2, 4 * s.matches - s.matchPoints2);
    putU16(buf, rec + TEAM_RECORD_CACHE.boardPointsLost2, 2 * file.boardsPerTeam * s.matches - s.boardPoints2);
    first += count;
  });
  return { bytes: buf, textChanges: changes };
}

// ===================================================================== caches

/** The file as it stood after round `rounds`: later cards blanked. */
function truncated(file: SwtWriteFile, rounds: number): SwtWriteFile {
  const blank: SwtWriteCard = { colour: 0, opponent: 0, result: 0, board: 0, noGame: false };
  return {
    ...file,
    roundsPaired: rounds,
    roundsPlayed: rounds,
    entries: file.entries.map((e) => ({ ...e, cards: e.cards.map((c, r) => (r < rounds ? c : blank)) })),
    teams: file.teams.map((t) => ({ ...t, cards: t.cards.map((c, r) => (r < rounds ? c : { colour: 0, opponent: 0, table: 0 })) })),
  };
}

interface EntryStats {
  paired: number;
  wins: number;
  draws: number;
  losses: number;
  points2: number;
  lastPaired: number;
  colourRun: number;
  colourDifference: number;
  colourPreference: number;
  scoreGroup: number;
  buchholz2: number;
  sumBuchholz2: number;
  directEncounter2: number;
  rank: number;
  place: number;
}

/**
 * FIDE-style colour data over the games before round `upTo` (0-based,
 * exclusive): the signed run of the last colour, whites − blacks, and the
 * preference (±4 absolute by a run of two, ±3 absolute by a difference of
 * two, ±2 strong, ±1 mild; + = white). Byes and forfeits are skipped.
 */
function colourData(colours: (1 | -1 | 0)[], upTo: number): { run: number; difference: number; preference: number } {
  let run = 0;
  let difference = 0;
  for (let r = 0; r < upTo; r++) {
    const w = colours[r];
    if (w === 0) continue;
    difference += w;
    run = run !== 0 && Math.sign(run) === w ? run + w : w;
  }
  let preference = 0;
  if (Math.abs(run) >= 2) preference = -2 * run;
  else if (Math.abs(difference) >= 2) preference = -Math.sign(difference) * 3;
  else if (Math.abs(difference) === 1) preference = -2 * difference;
  else if (run !== 0) preference = -run;
  return { run, difference, preference };
}

/** Ranks and shared places from sort keys (descending), ties last broken by entry number. */
function rankBy<T extends { index: number; keys: number[] }>(items: T[], placeKeys: number): Map<number, { rank: number; place: number }> {
  const sorted = [...items].sort((a, b) => {
    for (let k = 0; k < a.keys.length; k++) if (a.keys[k] !== b.keys[k]) return b.keys[k] - a.keys[k];
    return a.index - b.index;
  });
  const out = new Map<number, { rank: number; place: number }>();
  sorted.forEach((it, pos) => {
    const better = sorted.filter((o) => {
      for (let k = 0; k < placeKeys; k++) if (o.keys[k] !== it.keys[k]) return o.keys[k] > it.keys[k];
      return false;
    }).length;
    out.set(it.index, { rank: pos + 1, place: better + 1 });
  });
  return out;
}

function entryStats(file: SwtWriteFile): { entries: EntryStats[]; float: number[][] } {
  const E = file.entries;
  const P = file.roundsPaired;
  const swiss = file.kind === "individual" && !file.roundRobin;
  const isBye = (c: SwtWriteCard) => c.colour !== 0 && c.opponent > 0 && E[c.opponent - 1].dummy;
  const out: EntryStats[] = E.map((e) => {
    let paired = 0;
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let lastPaired = 0;
    e.cards.forEach((c, r) => {
      if (c.colour === 0) return;
      paired++;
      lastPaired = r + 1;
      if (c.result === 3) wins++;
      else if (c.result === 2) draws++;
      else if (c.result === 1) losses++;
    });
    return {
      paired,
      wins,
      draws,
      losses,
      points2: 2 * wins + draws,
      lastPaired,
      colourRun: 0,
      colourDifference: 0,
      colourPreference: 0,
      scoreGroup: 0,
      buchholz2: 0,
      sumBuchholz2: 0,
      directEncounter2: 0,
      rank: 0,
      place: 0,
    };
  });
  const float = E.map((e) => e.cards.map(() => 0));
  // Points × 2 before round r (0-based), from the cards with a colour.
  const before = E.map((e) => {
    const acc = [0];
    e.cards.forEach((c) => acc.push(acc[acc.length - 1] + (c.colour !== 0 ? points2(c.result) : 0)));
    return acc;
  });

  if (swiss) {
    E.forEach((e, i) => {
      if (e.dummy) return;
      const s = out[i];
      const colours = e.cards.map((c): 1 | -1 | 0 =>
        c.colour === 0 || isForfeitCard(c) || isBye(c) ? 0 : isWhite(c) ? 1 : -1,
      );
      const cd = colourData(colours, Math.max(0, s.lastPaired - 1));
      s.colourRun = cd.run;
      s.colourDifference = cd.difference;
      s.colourPreference = cd.preference;
      if (s.lastPaired > 0) {
        const r = s.lastPaired - 1;
        const own = before[i][r];
        const higher = new Set(
          E.filter((o) => !o.dummy && o.cards[r].colour !== 0)
            .map((o) => before[E.indexOf(o)][r])
            .filter((p) => p > own),
        );
        s.scoreGroup = 1 + higher.size;
      }
      e.cards.forEach((c, r) => {
        if (c.colour === 0) return;
        if (isBye(c) || (isForfeitCard(c) && c.result === 3)) float[i][r] = 0x20;
        else if (!isForfeitCard(c)) {
          const o = c.opponent - 1;
          float[i][r] = before[i][r] > before[o][r] ? 0x20 : before[i][r] < before[o][r] ? 0x10 : 0;
        }
      });
    });
    // Buchholz × 2: opponents' points, an opponent's absent rounds as draws;
    // a bye counts the player's own points, a forfeit loss nothing.
    const adjusted = E.map((e) =>
      e.cards.slice(0, P).reduce((a, c) => a + (c.colour === 0 ? 1 : points2(c.result)), 0),
    );
    E.forEach((e, i) => {
      if (e.dummy) return;
      out[i].buchholz2 = e.cards.slice(0, P).reduce((a, c) => {
        if (c.colour === 0) return a;
        if (isBye(c)) return a + out[i].points2;
        if (isForfeitCard(c) && c.result !== 3) return a;
        return a + adjusted[c.opponent - 1];
      }, 0);
    });
    E.forEach((e, i) => {
      if (e.dummy) return;
      out[i].sumBuchholz2 = e.cards
        .slice(0, P)
        .reduce(
          (a, c) =>
            c.colour === 0 || isBye(c) || (isForfeitCard(c) && c.result !== 3) ? a : a + out[c.opponent - 1].buchholz2,
          0,
        );
    });
    const ranks = rankBy(
      E.flatMap((e, i) => (e.dummy ? [] : [{ index: i, keys: [out[i].points2, out[i].buchholz2, out[i].sumBuchholz2] }])),
      3,
    );
    for (const [i, rp] of ranks) Object.assign(out[i], rp);
  } else if (file.kind === "individual") {
    // Round robin: the direct encounter among equal scores (−1 when alone).
    E.forEach((e, i) => {
      if (e.dummy) return;
      const tied = E.map((_, j) => j).filter((j) => j !== i && !E[j].dummy && out[j].points2 === out[i].points2);
      out[i].directEncounter2 =
        tied.length === 0
          ? -1
          : e.cards.reduce((a, c) => (c.colour !== 0 && tied.includes(c.opponent - 1) ? a + points2(c.result) : a), 0);
    });
    const ranks = rankBy(
      E.flatMap((e, i) => (e.dummy ? [] : [{ index: i, keys: [out[i].points2, out[i].directEncounter2] }])),
      2,
    );
    for (const [i, rp] of ranks) Object.assign(out[i], rp);
  } else {
    // Team files: the board ranking. Buchholz × 2 = the opponents' points
    // (46 / 87 in the sample: SwissChess adjusts for unplayed rounds by a
    // rule not found), the second value the opponents' Buchholz (87 / 87
    // given the first). Rank by points, percentage, roster place, Buchholz;
    // the place counts within one roster place (the board ranking).
    E.forEach((e, i) => {
      out[i].buchholz2 = e.cards
        .slice(0, P)
        .reduce((a, c) => (c.colour === 0 || c.opponent === 0 ? a : a + out[c.opponent - 1].points2), 0);
    });
    E.forEach((e, i) => {
      out[i].sumBuchholz2 = e.cards
        .slice(0, P)
        .reduce((a, c) => (c.colour === 0 || c.opponent === 0 ? a : a + out[c.opponent - 1].buchholz2), 0);
    });
    const keys = (i: number) => [
      out[i].points2,
      out[i].paired === 0 ? 0 : Math.round((10000 * out[i].points2) / (2 * out[i].paired)),
      -(E[i].team?.position ?? 0),
      out[i].buchholz2,
    ];
    const ranks = rankBy(E.map((_, i) => ({ index: i, keys: keys(i) })), 4);
    const byPosition = new Map<number, number[]>();
    E.forEach((e, i) => byPosition.set(e.team?.position ?? 0, [...(byPosition.get(e.team?.position ?? 0) ?? []), i]));
    for (const [i, rp] of ranks) out[i].rank = rp.rank;
    for (const list of byPosition.values()) {
      const within = rankBy(list.map((i) => ({ index: i, keys: keys(i) })), 0);
      for (const [i, rp] of within) out[i].place = rp.rank;
    }
  }
  return { entries: out, float };
}

interface TeamStats {
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  matchPoints2: number;
  boardPoints2: number;
  sumOpponents2: number;
  colourRun: number;
  colourDifference: number;
  colourPreference: number;
  colourRounds: number;
  rank: number;
  place: number;
  float: number[];
}

/** Team totals from the boards: match points 2-1-0 (× 2 = 4 / 2 / 0), board points × 2. */
function teamStatsOf(file: SwtWriteFile): TeamStats[] {
  const E = file.entries;
  const T = file.teams;
  const P = file.roundsPaired;
  // Board points × 2 of team i in round r.
  const bp = T.map((_, i) =>
    Array.from({ length: file.rounds }, (_, r) =>
      E.reduce((a, e) => (e.team?.number === i + 1 && e.cards[r].colour !== 0 ? a + points2(e.cards[r].result) : a), 0),
    ),
  );
  const out: TeamStats[] = T.map((tm, i) => {
    let matches = 0;
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let boardPoints2 = 0;
    let lastPaired = 0;
    const colours: (1 | -1 | 0)[] = [];
    tm.cards.forEach((c, r) => {
      colours.push(c.colour === 0 || c.opponent === 0 ? 0 : c.colour === 1 ? 1 : -1);
      if (r >= P || c.colour === 0) return;
      lastPaired = r + 1;
      matches++;
      boardPoints2 += bp[i][r];
      if (c.opponent === 0) return;
      const own = bp[i][r];
      const opp = bp[c.opponent - 1][r];
      if (own > opp) wins++;
      else if (own === opp) draws++;
      else losses++;
    });
    const cd = colourData(colours, Math.max(0, lastPaired - 1));
    return {
      matches,
      wins,
      draws,
      losses,
      matchPoints2: 4 * wins + 2 * draws,
      boardPoints2,
      sumOpponents2: 0,
      colourRun: cd.run,
      colourDifference: cd.difference,
      colourPreference: cd.preference,
      colourRounds: Math.max(0, lastPaired - 1),
      rank: 0,
      place: 0,
      float: tm.cards.map(() => 0),
    };
  });
  // Match points × 2 before round r.
  const mpBefore = T.map((tm, i) => {
    const acc = [0];
    tm.cards.forEach((c, r) => {
      let mp = 0;
      if (c.colour !== 0 && c.opponent !== 0) {
        const own = bp[i][r];
        const opp = bp[c.opponent - 1][r];
        mp = own > opp ? 4 : own === opp ? 2 : 0;
      }
      acc.push(acc[acc.length - 1] + mp);
    });
    return acc;
  });
  T.forEach((tm, i) => {
    tm.cards.forEach((c, r) => {
      if (c.colour === 0) return;
      let f = 0x01;
      if (c.opponent === 0) f |= 0x20;
      else if (mpBefore[i][r] > mpBefore[c.opponent - 1][r]) f |= 0x20;
      else if (mpBefore[i][r] < mpBefore[c.opponent - 1][r]) f |= 0x10;
      out[i].float[r] = f;
    });
    out[i].sumOpponents2 = tm.cards
      .slice(0, P)
      .reduce((a, c) => (c.colour === 0 || c.opponent === 0 ? a : a + out[c.opponent - 1].matchPoints2), 0);
  });
  const ranks = rankBy(
    T.map((_, i) => ({ index: i, keys: [out[i].matchPoints2, out[i].boardPoints2, out[i].sumOpponents2] })),
    3,
  );
  for (const [i, rp] of ranks) Object.assign(out[i], rp);
  return out;
}
