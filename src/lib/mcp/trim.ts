// Compact projections of REST responses for MCP (docs/plans/mcp-full-surface.md
// B2 "trim"). Pure, tolerant of missing fields and unexpected shapes: anything
// unrecognised is passed through unchanged so a trim can never hide data a
// caller could not otherwise get (tools offer `verbose: true` for the raw body).

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Copy only the listed keys that are present and not undefined. */
function pick(src: Obj, keys: readonly string[]): Obj {
  const out: Obj = {};
  for (const k of keys) {
    if (src[k] !== undefined) out[k] = src[k];
  }
  return out;
}

/** Drop null / undefined values (keeps false and 0). */
function compact(src: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(src)) {
    if (v !== null && v !== undefined) out[k] = v;
  }
  return out;
}

export function trimList<T, R>(items: unknown, fn: (item: T) => R): R[] | unknown {
  if (!Array.isArray(items)) return items;
  return items.map((i) => fn(i as T));
}

// ─── Tournament ─────────────────────────────────────────────────────────

const TOURNAMENT_KEYS = [
  "id",
  "name",
  "type",
  "status",
  "publicSlug",
  "rounds",
  "boardCount",
  "dateFrom",
  "dateTo",
  "location",
  "organizer",
  "federation",
  "timeControl",
  "timeControlType",
  "ratedFide",
  "ratedNational",
  "fideRatingType",
  "chiefArbiter",
  "pointsForBye",
  "rrMode",
  "koBracketFormat",
  "koGrandFinalMode",
  "koGamesPerMatch",
  "koRoundGames",
  "koPlayAllGames",
  "isMatch",
  "matchFirstWhite",
  "matchSections",
  "koRoundSections",
  "encounterSections",
  "roundPhases",
  "koAllStartUpper",
  "wamGameForm",
  "koUpperStartCount",
  "koLowerStartCount",
  "koArmageddonBidding",
  "koArmageddonMaxSeconds",
  "koSeedingMethod",
  "chess960",
  "chess960Mode",
  "pairingEngine",
  "pairingAlgorithm",
  "resultEntryMode",
  "onlinePlay",
  "onlineBaseMinutes",
  "onlineIncrementSeconds",
  "onlineChatEnabled",
  "encounterGames",
  "encounterMode",
  "encounterDrawsAllowed",
  "encounterPointsWin",
  "encounterPointsDraw",
  "encounterPointsLoss",
  "encounterScoring",
  "eventId",
  "registrationOpen",
  "fideMode",
  "visibility",
  // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) and its original.
  "isTestCopy",
  "testCopyOfId",
] as const;

/** GET /api/tournaments/{id}: drop nested player/team rows (counts instead) and noisy config. */
export function trimTournament(t: unknown): unknown {
  if (!isObj(t)) return t;
  const out = pick(t, TOURNAMENT_KEYS);
  if (Array.isArray(t.players)) {
    const players = t.players as Obj[];
    out.playerCount = players.length;
    out.activePlayerCount = players.filter((p) => isObj(p) && p.active !== false).length;
  }
  if (Array.isArray(t.teams)) out.teamCount = t.teams.length;
  if (Array.isArray(t.roundsList)) {
    out.roundsList = (t.roundsList as unknown[]).filter(isObj).map((r) =>
      compact(pick(r, ["roundNumber", "status", "stageId", "koTiebreakStage"])),
    );
  }
  if (Array.isArray(t.tiebreakConfigs)) {
    out.tiebreaks = (t.tiebreakConfigs as unknown[])
      .filter(isObj)
      .map((c) => c.type ?? c.tiebreakType)
      .filter((v) => v !== undefined);
  }
  if (isObj(t.createdBy) && typeof t.createdBy.name === "string") {
    out.createdBy = t.createdBy.name;
  }
  return compact(out);
}

// ─── Player ─────────────────────────────────────────────────────────────

const PLAYER_KEYS = [
  "id",
  "startingRank",
  "name",
  "title",
  "ratingInternational",
  "ratingNational",
  "fideId",
  "pkz",
  "federation",
  "club",
  "sex",
  "group",
  "subgroupId",
  "active",
  "withdrawnAt",
  "koBracket",
  "pointsAdd",
  // Remarks: the staff one is only in the REST rows of the tournament staff
  // (GET /players strips it for a read-only arbiter, src/lib/player-read-only.ts).
  "publicRemark",
  "staffRemark",
] as const;

export function trimPlayer(p: unknown): unknown {
  if (!isObj(p)) return p;
  const out = pick(p, PLAYER_KEYS);
  if (typeof p.birthDate === "string" && /^\d{4}/.test(p.birthDate)) {
    out.birthYear = Number(p.birthDate.slice(0, 4));
  }
  return compact(out);
}

// ─── Round ──────────────────────────────────────────────────────────────

function trimSide(p: unknown): unknown {
  if (!isObj(p)) return p ?? null;
  return compact(
    pick(p, ["id", "name", "startingRank", "ratingInternational", "ratingNational"]),
  );
}

/** Team roster row (`TeamMember` incl. `player`) → `{ playerId, board, name }`, the ids set_board_lineup needs. */
function trimTeamMember(m: unknown): unknown {
  if (!isObj(m)) return m;
  const player = isObj(m.player) ? m.player : {};
  return compact({
    playerId: m.playerId ?? player.id,
    board: m.boardNumber,
    name: player.name,
  });
}

function trimTeamSide(t: unknown): unknown {
  if (!isObj(t)) return t ?? null;
  const out = compact(pick(t, ["id", "name", "shortName"]));
  if (Array.isArray(t.members)) out.members = (t.members as unknown[]).map(trimTeamMember);
  return out;
}

function trimPairing(p: unknown): unknown {
  if (!isObj(p)) return p;
  return compact({
    id: p.id,
    board: p.boardNumber,
    white: trimSide(p.whitePlayer ?? (p.whitePlayerId ? { id: p.whitePlayerId } : null)),
    black: trimSide(p.blackPlayer ?? (p.blackPlayerId ? { id: p.blackPlayerId } : null)) ?? null,
    result: p.result,
    encounterResults: p.encounterResults ?? undefined,
    koBracketSlot: p.koBracketSlot,
    koMatchNumber: p.koMatchNumber,
    chess960Sp: p.chess960Sp,
    broadcastGameId: isObj(p.broadcastGame) ? p.broadcastGame.id : undefined,
  });
}

function trimTeamPairing(tp: unknown): unknown {
  if (!isObj(tp)) return tp;
  return compact({
    id: tp.id,
    home: trimTeamSide(tp.homeTeam ?? (tp.homeTeamId ? { id: tp.homeTeamId } : null)),
    away: trimTeamSide(tp.awayTeam ?? (tp.awayTeamId ? { id: tp.awayTeamId } : null)) ?? null,
    homeScore: tp.homeScore,
    awayScore: tp.awayScore,
    isForfeit: tp.isForfeit || undefined,
    koBracketSlot: tp.koBracketSlot,
    koMatchNumber: tp.koMatchNumber,
    // Team leagues (final review): the report state and the boards' official
    // results explain a score that does not add up to the boards.
    reportStatus: tp.reportStatus === "OPEN" ? undefined : tp.reportStatus,
    // League match facts: the match's own date (null = the round's date) and
    // the first original date of a postponed match (postpone_team_match;
    // the effective date and venue: list_team_fixtures).
    scheduledAt: tp.scheduledAt,
    postponedFrom: tp.postponedFrom,
    boards: Array.isArray(tp.boardPairings)
      ? (tp.boardPairings as unknown[]).map((b) => {
          if (!isObj(b)) return b;
          return compact({
            id: b.id,
            board: b.boardNumber,
            white: trimSide(b.whitePlayer ?? (b.whitePlayerId ? { id: b.whitePlayerId } : null)),
            black: trimSide(b.blackPlayer ?? (b.blackPlayerId ? { id: b.blackPlayerId } : null)) ?? null,
            result: b.result,
            officialResult: b.officialResult ?? undefined,
            chess960Sp: b.chess960Sp,
            broadcastGameId: isObj(b.broadcastGame) ? b.broadcastGame.id : undefined,
          });
        })
      : undefined,
  });
}

/**
 * GET /api/tournaments/{id}/rounds/{n}. The route includes `teamPairings`
 * (an array, possibly empty) only for team tournaments, so its presence marks
 * a team round: `{ kind: "team", matches[] }` with home/away rosters
 * (`members[].playerId`) and per-board rows. Individual rounds become
 * `{ kind: "individual", pairings[] }`.
 */
export function trimRound(r: unknown): unknown {
  if (!isObj(r)) return r;
  const head = compact(
    pick(r, [
      "id",
      "roundNumber",
      "status",
      "stageId",
      "wamPhase",
      "koBracketType",
      "koRoundIndex",
      "koTiebreakStage",
      "koParentRoundNumber",
      "chess960Sp",
    ]),
  );
  if (Array.isArray(r.teamPairings)) {
    return { ...head, kind: "team", matches: (r.teamPairings as unknown[]).map(trimTeamPairing) };
  }
  const pairings = Array.isArray(r.pairings) ? (r.pairings as unknown[]) : [];
  return { ...head, kind: "individual", pairings: pairings.map(trimPairing) };
}

// ─── Standings ──────────────────────────────────────────────────────────

function tiebreakAbbreviations(columns: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (Array.isArray(columns)) {
    for (const c of columns) {
      if (isObj(c) && typeof c.type === "string") {
        map.set(c.type, typeof c.abbreviation === "string" ? c.abbreviation : c.type);
      }
    }
  }
  return map;
}

const STANDING_ROW_KEYS = [
  "rank",
  "playerId",
  "teamId",
  "id",
  "name",
  "shortName",
  "rating",
  "averageRating",
  "score",
  "matchPoints",
  "gamePoints",
  "withdrawn",
  "playerName",
  "eliminatedInRound",
] as const;

/** `view=final` entries (`FinalRankingEntry`, src/lib/stages/final-ranking.ts). */
const FINAL_ENTRY_KEYS = [
  "rank",
  "entrantId",
  "playerId",
  "teamId",
  "score",
  "withdrawn",
  "exitStageName",
  "playoffRank",
  "stillCompeting",
  "group",
  "groupIndex",
  "groupLabel",
] as const;

function trimStandingRow(row: unknown, abbr: Map<string, string>, final = false): unknown {
  if (!isObj(row)) return row;
  const out = compact(pick(row, final ? FINAL_ENTRY_KEYS : STANDING_ROW_KEYS));
  // exitRank is null while the entrant is still competing in its exit stage; keep that null.
  if (final && row.exitRank !== undefined) out.exitRank = row.exitRank;
  if (Array.isArray(row.tiebreaks)) {
    const tb: Obj = {};
    for (const t of row.tiebreaks) {
      if (isObj(t) && typeof t.type === "string") tb[abbr.get(t.type) ?? t.type] = t.value;
    }
    out.tb = tb;
  }
  return out;
}

function trimStandingsTable(table: Obj): Obj {
  const abbr = tiebreakAbbreviations(table.tiebreakColumns);
  const final = table.view === "final";
  const out: Obj = {};
  for (const [k, v] of Object.entries(table)) {
    if (k === "rows") out.rows = trimList(v, (row) => trimStandingRow(row, abbr));
    else if (k === "tiebreakColumns")
      out.tiebreakColumns = Array.isArray(v)
        ? (v as unknown[]).map((c) => (isObj(c) ? (c.abbreviation ?? c.type) : c))
        : v;
    else if (k === "groups" && Array.isArray(v))
      out.groups = v.map((g) => (isObj(g) ? trimStandingsTable(g) : g));
    // WAM: groups[].standings is a full { rows, tiebreakColumns } table.
    else if (k === "standings" && isObj(v)) out.standings = trimStandingsTable(v);
    else if (k === "entries" && Array.isArray(v))
      out.entries = v.map((e) => trimStandingRow(e, abbr, final));
    else if (k === "ratingPreviewOrder") continue;
    else out[k] = v;
  }
  return out;
}

/**
 * Standings (GET /api/tournaments/{id}/standings or the public snapshot):
 * per row keep rank/id/name/rating/points and fold tiebreaks into
 * `tb: { <abbreviation>: value }`. Handles `rows` (individual/team),
 * grouped `groups[].rows`, WAM `groups[].standings.rows`
 * (src/lib/wam/wam-calculator.ts), knockout `entries` and `view=final`
 * entries (exit stage/rank, playoff rank, still competing, group);
 * unknown shapes pass through.
 */
export function trimStandings(s: unknown): unknown {
  if (!isObj(s)) return s;
  return trimStandingsTable(s);
}
