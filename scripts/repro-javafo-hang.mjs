// Reproduce a JaVaFo hang directly (no daemon) using a recorded seed from
// the swiss-engines-compare fuzz. Generates the same TRF the test would,
// then runs `java -jar javafo.jar -p ...` with a timeout so we can confirm
// whether JaVaFo itself hangs or whether it's a daemon protocol issue.
//
// Usage:  npx tsx scripts/repro-javafo-hang.mjs <seed> <playerCount> <ratingStyle> <resultStyle>

import { writeFileSync, mkdtempSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [seed, playerCount, ratingStyle, resultStyle] = process.argv.slice(2);
if (!seed) {
  console.error("Usage: repro-javafo-hang.mjs <seed> <playerCount> <ratingStyle> <resultStyle>");
  process.exit(2);
}

// Inline the helpers we need so we don't pull in vitest's expect.
function mulberry32(s) {
  s = s | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function generatePlayers(count, style, rng) {
  return Array.from({ length: count }, (_, i) => {
    let rating;
    switch (style) {
      case "spread":    rating = 1200 + Math.floor(rng() * 1200); break;
      case "clustered": rating = 1800 + Math.floor(rng() * 200);  break;
      case "uniform":   rating = 1500;                            break;
    }
    return { id: `p${i + 1}`, rating };
  });
}
function roundsForPlayerCount(pc, rng) {
  const minR = Math.max(3, Math.ceil(Math.log2(pc)) - 1);
  const maxR = Math.min(Math.ceil(Math.log2(pc)) + 2, pc - 1);
  return minR + Math.floor(rng() * (maxR - minR + 1));
}
function simulateResult(wr, br, style, rng) {
  const diff = wr - br;
  const ew = 1 / (1 + Math.pow(10, -diff / 400));
  const r = rng();
  switch (style) {
    case "realistic": return r < 0.35 ? 0.5 : (rng() < ew ? 1 : 0);
    case "decisive":  return r < ew ? 1 : 0;
    case "drawish":   return r < 0.6 ? 0.5 : (rng() < ew ? 1 : 0);
  }
}

const trfModule = await import(
  pathToFileURL(join(process.cwd(), "src/lib/pairing/trf-writer.ts")).href
);
const bbpModule = await import(
  pathToFileURL(join(process.cwd(), "src/lib/pairing/bbp-engine.ts")).href
);

const seedNum = parseInt(seed, 10);
const pc = parseInt(playerCount, 10);
const rng = mulberry32(seedNum);
const players = generatePlayers(pc, ratingStyle, rng);
const ratingMap = new Map(players.map((p) => [p.id, p.rating]));
const rounds = roundsForPlayerCount(pc, rng);
console.log(`config: seed=${seedNum} pc=${pc} rounds=${rounds} rating=${ratingStyle} result=${resultStyle}`);

const bbp = new bbpModule.BbpPairingsEngine();
const gameHistory = [];
const dir = mkdtempSync(join(tmpdir(), "javafo-repro-"));

const javaPath = process.env.JAVA_PATH ?? "java";
const jarPath = process.env.JAVAFO_PATH ?? join(process.cwd(), "bin", "javafo.jar");

for (let round = 1; round <= rounds; round++) {
  if (round > 1 && rng() < 0.25) {
    const active = players.filter((p) => !p.withdrawn);
    if (active.length > 4) {
      const target = active[Math.floor(rng() * active.length)];
      target.withdrawn = true;
      console.log(`[round ${round}] withdraw ${target.id}`);
    }
  }

  const input = { players, gameHistory };
  const trf = trfModule.pairingInputToTrf(input, round);
  const trfPath = join(dir, `r${round}.trf`);
  const outPath = join(dir, `r${round}.out`);
  writeFileSync(trfPath, trf);

  const start = Date.now();
  const res = spawnSync(javaPath, ["-jar", jarPath, "-p", outPath, trfPath], {
    timeout: 30_000,
    encoding: "utf-8",
  });
  const took = Date.now() - start;
  const status = res.signal ? `SIGNAL=${res.signal}` : `EXIT=${res.status}`;
  console.log(`[round ${round}] javafo ${status} in ${took}ms`);
  if (res.signal === "SIGTERM" || took > 25_000) {
    console.log("HANG CONFIRMED. TRF saved at:", trfPath);
    console.log("stdout (first 400):", (res.stdout ?? "").slice(0, 400));
    console.log("stderr (first 400):", (res.stderr ?? "").slice(0, 400));
    process.exit(7);
  }

  const bbpOut = await bbp.generatePairings(input);
  const roundGames = [];
  for (const p of bbpOut.pairings) {
    const wr = ratingMap.get(p.white) ?? 1500;
    const br = ratingMap.get(p.black) ?? 1500;
    const result = simulateResult(wr, br, resultStyle, rng);
    roundGames.push({ white: p.white, black: p.black, result });
  }
  for (const b of bbpOut.byes) {
    roundGames.push({ white: b.player, black: "", result: 1 });
  }
  gameHistory.push(roundGames);
}

console.log("Completed without hang.");
