// Read a single tag back out of our own normalized PGN serialization
// (makePgn output) — used for row identity and API display without
// re-parsing the whole game.

export function extractPgnTag(pgn: string, tag: string): string | null {
  const match = pgn.match(new RegExp(`^\\[${tag} "(.*)"\\]$`, "m"));
  return match ? match[1] : null;
}
