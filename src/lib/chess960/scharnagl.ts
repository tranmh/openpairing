// Scharnagl numbering for Chess960 starting positions (SP 0–959).
// Reference: https://www.chessprogramming.org/Reinhard_Scharnagl
// SP 518 is the classical chess start.

export const STANDARD_SP = 518;

// The ten ways to place two knights on five free squares, indexed by N5N.
const KNIGHT_TABLE: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [1, 2],
  [1, 3],
  [1, 4],
  [2, 3],
  [2, 4],
  [3, 4],
];

/**
 * Derive the white back rank (a–h, uppercase letters) for a Scharnagl
 * starting-position number.
 */
export function spToBackRank(sp: number): string {
  if (!Number.isInteger(sp) || sp < 0 || sp > 959) {
    throw new RangeError(`Chess960 SP must be an integer in [0, 959], got ${sp}`);
  }
  const rank: (string | null)[] = Array(8).fill(null);

  // Light-square bishop on b, d, f or h; dark-square bishop on a, c, e or g.
  rank[2 * (sp % 4) + 1] = "B";
  rank[2 * (Math.floor(sp / 4) % 4)] = "B";

  // Queen on the q-th free square.
  const q = Math.floor(sp / 16) % 6;
  placeOnFreeSquare(rank, q, "Q");

  // Knights on the n4-th combination of the remaining five squares.
  const [k1, k2] = KNIGHT_TABLE[Math.floor(sp / 96)];
  placeOnFreeSquare(rank, k2, "N");
  placeOnFreeSquare(rank, k1, "N");

  // Remaining three squares get rook, king, rook — king between by construction.
  placeOnFreeSquare(rank, 0, "R");
  placeOnFreeSquare(rank, 0, "K");
  placeOnFreeSquare(rank, 0, "R");

  return rank.join("");
}

function placeOnFreeSquare(rank: (string | null)[], index: number, piece: string): void {
  let free = -1;
  for (let file = 0; file < 8; file++) {
    if (rank[file] === null && ++free === index) {
      rank[file] = piece;
      return;
    }
  }
  throw new Error("unreachable: no free square");
}

/**
 * Full starting FEN with Shredder-style castling letters (rook files,
 * kingside first), e.g. SP 518 → ".../RNBQKBNR w HAha - 0 1".
 */
export function spToFen(sp: number): string {
  const rank = spToBackRank(sp);
  const queensideRook = rank.indexOf("R");
  const kingsideRook = rank.lastIndexOf("R");
  const files = "abcdefgh";
  const castling =
    files[kingsideRook].toUpperCase() +
    files[queensideRook].toUpperCase() +
    files[kingsideRook] +
    files[queensideRook];
  return `${rank.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${rank} w ${castling} - 0 1`;
}

let backRankToSp: Map<string, number> | null = null;

function getBackRankIndex(): Map<string, number> {
  if (!backRankToSp) {
    backRankToSp = new Map();
    for (let sp = 0; sp < 960; sp++) backRankToSp.set(spToBackRank(sp), sp);
  }
  return backRankToSp;
}

/**
 * Parse a FEN and return its Scharnagl number, or null when it is not a
 * legal Chess960 starting position. Accepts Shredder (HAha) and X-FEN
 * (KQkq) castling fields, and tolerates missing move counters.
 */
export function fenToSp(fen: string): number | null {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 1) return null;
  const ranks = parts[0].split("/");
  if (ranks.length !== 8) return null;

  // ranks[0] = rank 8 (black back) … ranks[7] = rank 1 (white back)
  const blackBack = ranks[0];
  const whiteBack = ranks[7];
  if (ranks[1] !== "pppppppp") return null;
  if (ranks[6] !== "PPPPPPPP") return null;
  if (!ranks.slice(2, 6).every((r) => r === "8")) return null;
  if (blackBack !== whiteBack.toLowerCase()) return null;

  // Side to move must be white (or absent).
  if (parts.length >= 2 && parts[1] !== "w") return null;

  const sp = getBackRankIndex().get(whiteBack);
  return sp ?? null;
}

export function isStandardStart(sp: number): boolean {
  return sp === STANDARD_SP;
}
