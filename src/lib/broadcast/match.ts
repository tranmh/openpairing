// Match parsed games to pairings. Strategy (per plan): manual mapping, then
// venue Board tag + offset, then fuzzy name match. Anything ambiguous becomes
// UNMATCHED — a game is never guessed silently; the arbiter resolves it in
// the manual-match table.

import type {
  BoardMapping,
  CandidatePairing,
  MatchResult,
  ParsedGame,
  UnmatchedReason,
} from "./types";

export const CHESS960_SP_MISMATCH = "chess960-sp-mismatch";

/**
 * Match every parsed game against the round's candidate pairings.
 * Each candidate is claimed at most once; results keep the input game order.
 */
export function matchGames(
  parsed: ParsedGame[],
  candidates: CandidatePairing[],
  mapping: BoardMapping | null = null,
): MatchResult[] {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  // One board can have several games: a knockout match plays all of its games there.
  const byBoard = new Map<number, CandidatePairing[]>();
  for (const c of candidates) byBoard.set(c.boardNumber, [...(byBoard.get(c.boardNumber) ?? []), c]);
  const claimed = new Set<string>();

  // Venue boards reported by more than one game are unusable for board-based
  // matching (covers the duplicate-boards producer anomaly).
  const venueBoardCounts = new Map<number, number>();
  for (const game of parsed) {
    if (game.venueBoard !== null) {
      venueBoardCounts.set(game.venueBoard, (venueBoardCounts.get(game.venueBoard) ?? 0) + 1);
    }
  }

  return parsed.map((game) => {
    const result = matchOne(game, byId, byBoard, candidates, mapping, venueBoardCounts);
    if (result.status === "MATCHED" && result.pairingId) {
      if (claimed.has(result.pairingId)) {
        return unmatched(game, "pairing-already-matched");
      }
      claimed.add(result.pairingId);
    }
    return result;
  });
}

function matchOne(
  game: ParsedGame,
  byId: Map<string, CandidatePairing>,
  byBoard: Map<number, CandidatePairing[]>,
  candidates: CandidatePairing[],
  mapping: BoardMapping | null,
  venueBoardCounts: Map<number, number>,
): MatchResult {
  const venueBoardUsable =
    game.venueBoard !== null && venueBoardCounts.get(game.venueBoard) === 1;

  if (game.venueBoard !== null && !venueBoardUsable) {
    const byNames = matchByNames(game, candidates);
    return byNames ?? unmatched(game, "duplicate-venue-board");
  }

  // 1. Manual venue-board mapping set by the arbiter wins outright.
  if (venueBoardUsable && mapping?.manual) {
    const targetId = mapping.manual[String(game.venueBoard)];
    if (targetId !== undefined) {
      const candidate = byId.get(targetId);
      return candidate
        ? matched(game, candidate, "manual")
        : unmatched(game, "no-candidate");
    }
  }

  // 2. Venue board + offset — but never against the names' explicit veto.
  if (venueBoardUsable) {
    const candidate = gameAtBoard(game, byBoard.get(game.venueBoard! + (mapping?.offset ?? 0)) ?? []);
    if (candidate && candidate.blackName !== null) {
      if (namesContradict(game, candidate)) {
        return unmatched(game, "board-name-conflict");
      }
      return matched(game, candidate, "board");
    }
  }

  // 3. Fuzzy name fallback.
  const byNames = matchByNames(game, candidates);
  if (byNames) return byNames;

  if (game.venueBoard === null && (!game.whiteName || !game.blackName)) {
    return unmatched(game, "no-board-or-names");
  }
  return unmatched(game, "no-candidate");
}

/**
 * The game played at a board now: the one the names fit, the first without a
 * result before one already decided.
 */
function gameAtBoard(game: ParsedGame, here: CandidatePairing[]): CandidatePairing | undefined {
  if (here.length < 2) return here[0];
  const fitting = here.filter(
    (c) =>
      game.whiteName && game.blackName && c.blackName !== null &&
      namesMatch(game.whiteName, c.whiteName) && namesMatch(game.blackName, c.blackName),
  );
  return fitting.find((c) => !c.decided) ?? fitting[0] ?? here.find((c) => !c.decided) ?? here[here.length - 1];
}

function matchByNames(game: ParsedGame, candidates: CandidatePairing[]): MatchResult | null {
  if (!game.whiteName || !game.blackName) return null;

  const straight = candidates.filter(
    (c) =>
      c.blackName !== null &&
      namesMatch(game.whiteName!, c.whiteName) &&
      namesMatch(game.blackName!, c.blackName),
  );
  if (straight.length === 1) return matched(game, straight[0], "names");
  if (straight.length > 1) return unmatched(game, "ambiguous-names");

  const reversed = candidates.filter(
    (c) =>
      c.blackName !== null &&
      namesMatch(game.whiteName!, c.blackName!) &&
      namesMatch(game.blackName!, c.whiteName),
  );
  if (reversed.length >= 1) return unmatched(game, "colors-reversed");

  return null;
}

/** Both reported names actively disagree with the board-matched pairing. */
function namesContradict(game: ParsedGame, candidate: CandidatePairing): boolean {
  if (!game.whiteName || !game.blackName || candidate.blackName === null) return false;
  return (
    !namesMatch(game.whiteName, candidate.whiteName) &&
    !namesMatch(game.blackName, candidate.blackName)
  );
}

function matched(game: ParsedGame, candidate: CandidatePairing, via: MatchResult["via"]): MatchResult {
  const warnings: string[] = [];
  if (
    candidate.chess960Sp != null &&
    game.chess960Sp !== null &&
    game.chess960Sp !== candidate.chess960Sp
  ) {
    warnings.push(CHESS960_SP_MISMATCH);
  }
  return { game, status: "MATCHED", pairingId: candidate.id, via, reason: null, warnings };
}

function unmatched(game: ParsedGame, reason: UnmatchedReason): MatchResult {
  return { game, status: "UNMATCHED", pairingId: null, via: null, reason, warnings: [] };
}

// --- Name matching -----------------------------------------------------------

/**
 * Fuzzy person-name comparison: diacritics/case-insensitive, tolerates
 * "Lastname, Firstname" ↔ "Firstname Lastname" and abbreviated given names
 * ("Carlsen, M." ↔ "Magnus Carlsen"). Requires at least one full token to
 * agree exactly, and every token of the shorter name to be accounted for.
 */
export function namesMatch(a: string, b: string): boolean {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (ta.length === 0 || tb.length === 0) return false;

  const [shorter, longer] = ta.length <= tb.length ? [ta, tb] : [tb, ta];

  if (!shorter.some((t) => t.length > 1 && longer.includes(t))) return false;

  const remaining = [...longer];
  for (const token of shorter) {
    const idx = remaining.findIndex(
      (other) =>
        other === token ||
        (token.length === 1 && other.startsWith(token)) ||
        (other.length === 1 && token.startsWith(other)),
    );
    if (idx === -1) return false;
    remaining.splice(idx, 1);
  }
  return true;
}

function nameTokens(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[\s,.'’-]+/)
    .filter(Boolean)
    .sort();
}
