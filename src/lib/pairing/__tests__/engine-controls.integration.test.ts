/**
 * Integration tests for pairing engine controls.
 * Each test generates a TRF, runs the actual bbpPairings/JaVaFo binary,
 * and validates that the output pairings respect the specified constraints.
 */
import { describe, it, expect } from "vitest";
import { pairingInputToTrf, teamPairingInputToTrf } from "../trf-writer";
import { writeFile, unlink, readFile, access } from "fs/promises";
import { execFile, execFileSync } from "child_process";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";
import type { PairingInput, PairingOutput, PairingPlayer, PastGame } from "../types";

const BBP_PATH = join(process.cwd(), "bin", "bbpPairings");
const JAVAFO_PATH = join(process.cwd(), "bin", "javafo.jar");

async function hasBbp(): Promise<boolean> {
  try { await access(BBP_PATH); return true; } catch { return false; }
}
async function hasJavafo(): Promise<boolean> {
  try {
    await access(JAVAFO_PATH);
    execFileSync("java", ["-version"], { stdio: "pipe", timeout: 5000 });
    return true;
  } catch { return false; }
}

// ─── Helpers ────────────────────────────────────────────────

function makePlayers(count: number, opts?: { clubGroups?: number[][]; withdrawn?: number[] }): PairingPlayer[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    rating: 2400 - i * 50,
    ...(opts?.withdrawn?.includes(i) ? { withdrawn: true } : {}),
  }));
}

function simulateRound(players: PairingPlayer[], roundIndex: number): PastGame[] {
  // Simple deterministic pairing: top vs bottom
  const active = players.filter((p) => !p.withdrawn);
  const games: PastGame[] = [];
  const half = Math.floor(active.length / 2);
  for (let i = 0; i < half; i++) {
    const w = active[roundIndex % 2 === 0 ? i : active.length - 1 - i];
    const b = active[roundIndex % 2 === 0 ? active.length - 1 - i : i];
    games.push({
      white: w.id,
      black: b.id,
      result: i % 3 === 0 ? 1 : i % 3 === 1 ? 0.5 : 0,
    });
  }
  if (active.length % 2 === 1) {
    games.push({ white: active[half].id, black: "", result: 1 }); // bye
  }
  return games;
}

async function runBbp(trf: string, algorithm: "dutch" | "burstein" = "dutch"): Promise<PairingOutput> {
  const id = randomUUID();
  const inputPath = join(tmpdir(), `bbp-${id}.trf`);
  const outputPath = join(tmpdir(), `bbp-out-${id}.trf`);
  try {
    await writeFile(inputPath, trf);
    await new Promise<void>((resolve, reject) => {
      execFile(BBP_PATH, [`--${algorithm}`, inputPath, "-p", outputPath], { timeout: 15000 }, (error, _stdout, stderr) => {
        if (error) reject(new Error(`bbpPairings failed: ${stderr || error.message}`));
        else resolve();
      });
    });
    const output = await readFile(outputPath, "utf-8");
    return parseRawOutput(output);
  } finally {
    await unlink(inputPath).catch(() => {});
    await unlink(outputPath).catch(() => {});
  }
}

async function runJavafo(trf: string): Promise<PairingOutput> {
  const id = randomUUID();
  const inputPath = join(tmpdir(), `javafo-${id}.trf`);
  const outputPath = join(tmpdir(), `javafo-out-${id}.trf`);
  try {
    await writeFile(inputPath, trf);
    await new Promise<void>((resolve, reject) => {
      execFile("java", ["-jar", JAVAFO_PATH, inputPath, "-p", outputPath], { timeout: 15000 }, (error, _stdout, stderr) => {
        if (error) reject(new Error(`JaVaFo failed: ${stderr || error.message}`));
        else resolve();
      });
    });
    const output = await readFile(outputPath, "utf-8");
    return parseRawOutput(output);
  } finally {
    await unlink(inputPath).catch(() => {});
    await unlink(outputPath).catch(() => {});
  }
}

function parseRawOutput(raw: string): PairingOutput {
  const lines = raw.trim().split("\n");
  const pairings: { white: string; black: string }[] = [];
  const byes: { player: string }[] = [];
  const numBoards = parseInt(lines[0]);
  for (let i = 1; i <= numBoards; i++) {
    const [w, b] = lines[i].split(" ").map(Number);
    if (b === 0) byes.push({ player: `p${w}` });
    else if (w === 0) byes.push({ player: `p${b}` });
    else pairings.push({ white: `p${w}`, black: `p${b}` });
  }
  return { pairings, byes };
}

function getPairedPlayerIds(output: PairingOutput): Set<string> {
  const ids = new Set<string>();
  for (const p of output.pairings) { ids.add(p.white); ids.add(p.black); }
  for (const b of output.byes) ids.add(b.player);
  return ids;
}

function arePairedTogether(output: PairingOutput, id1: string, id2: string): boolean {
  return output.pairings.some(
    (p) => (p.white === id1 && p.black === id2) || (p.white === id2 && p.black === id1)
  );
}

// ─── Forbidden pairs ────────────────────────────────────────

describe("Forbidden pairs — bbpPairings", async () => {
  const available = await hasBbp();

  it.skipIf(!available)("respects single forbidden pair across 3 rounds", async () => {
    const players = makePlayers(8);
    const gameHistory: PastGame[][] = [];

    for (let r = 0; r < 3; r++) {
      const input: PairingInput = {
        players,
        gameHistory,
        controls: {
          forbiddenPairs: [["p1", "p2"]],
          totalRounds: 5,
        },
      };
      const trf = pairingInputToTrf(input, r + 1);
      const output = await runBbp(trf);
      expect(arePairedTogether(output, "p1", "p2"), `Round ${r + 1}: p1 and p2 should never be paired`).toBe(false);
      // Add this round to history
      gameHistory.push(output.pairings.map((p) => ({
        white: p.white, black: p.black, result: 0.5,
      })));
    }
  });

  it.skipIf(!available)("respects multiple forbidden pairs", async () => {
    const players = makePlayers(8);
    const input: PairingInput = {
      players,
      gameHistory: [],
      controls: {
        forbiddenPairs: [["p1", "p2"], ["p3", "p4"], ["p5", "p6"]],
        totalRounds: 5,
      },
    };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf);
    expect(arePairedTogether(output, "p1", "p2")).toBe(false);
    expect(arePairedTogether(output, "p3", "p4")).toBe(false);
    expect(arePairedTogether(output, "p5", "p6")).toBe(false);
  });
});

describe("Forbidden pairs — JaVaFo", async () => {
  const available = await hasJavafo();

  it.skipIf(!available)("respects forbidden pair", async () => {
    const players = makePlayers(8);
    const input: PairingInput = {
      players,
      gameHistory: [],
      controls: {
        forbiddenPairs: [["p1", "p2"]],
        totalRounds: 5,
      },
    };
    const trf = pairingInputToTrf(input, 1);
    const output = await runJavafo(trf);
    expect(arePairedTogether(output, "p1", "p2")).toBe(false);
  });
});

// ─── Club protection ────────────────────────────────────────

describe("Club protection — bbpPairings", async () => {
  const available = await hasBbp();

  it.skipIf(!available)("prevents same-club pairing in round 1", async () => {
    const players = makePlayers(8);
    const input: PairingInput = {
      players,
      gameHistory: [],
      controls: {
        clubGroups: [["p1", "p2", "p3", "p4"], ["p5", "p6", "p7", "p8"]],
        totalRounds: 7,
      },
    };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf);

    // No intra-club pairings
    const club1 = new Set(["p1", "p2", "p3", "p4"]);
    const club2 = new Set(["p5", "p6", "p7", "p8"]);
    for (const p of output.pairings) {
      const bothClub1 = club1.has(p.white) && club1.has(p.black);
      const bothClub2 = club2.has(p.white) && club2.has(p.black);
      expect(bothClub1 || bothClub2, `${p.white} vs ${p.black} are from the same club`).toBe(false);
    }
  });
});

// ─── Baku acceleration ──────────────────────────────────────

describe("Baku acceleration — bbpPairings", async () => {
  const available = await hasBbp();

  it.skipIf(!available)("accepts TRF with Baku acceleration and produces valid pairings", async () => {
    const players = makePlayers(16);
    const input: PairingInput = {
      players,
      gameHistory: [],
      controls: {
        accelerationType: "BAKU",
        totalRounds: 7,
      },
    };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf);
    expect(output.pairings.length).toBe(8); // 16 players = 8 boards
    expect(output.byes.length).toBe(0);
  });

  it.skipIf(!available)("Baku + forbidden pairs combined", async () => {
    const players = makePlayers(16);
    const input: PairingInput = {
      players,
      gameHistory: [],
      controls: {
        accelerationType: "BAKU",
        totalRounds: 7,
        forbiddenPairs: [["p1", "p16"]],
      },
    };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf);
    expect(arePairedTogether(output, "p1", "p16")).toBe(false);
    expect(output.pairings.length).toBe(8);
  });
});

// ─── Initial color ──────────────────────────────────────────

describe("Initial color — bbpPairings", async () => {
  const available = await hasBbp();

  it.skipIf(!available)("initialColor=W: top player is white on board 1", async () => {
    const players = makePlayers(8);
    const input: PairingInput = {
      players,
      gameHistory: [],
      controls: { initialColor: "W" },
    };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf);
    // Board 1: highest-rated player (p1) should be white
    expect(output.pairings[0].white).toBe("p1");
  });

  it.skipIf(!available)("initialColor=B: top player is black on board 1", async () => {
    const players = makePlayers(8);
    const input: PairingInput = {
      players,
      gameHistory: [],
      controls: { initialColor: "B" },
    };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf);
    // Board 1: highest-rated player (p1) should be black
    expect(output.pairings[0].black).toBe("p1");
  });
});

// ─── Combined controls ──────────────────────────────────────

describe("Combined controls — bbpPairings", async () => {
  const available = await hasBbp();

  it.skipIf(!available)("forbidden pairs + club protection + initial color all respected", async () => {
    const players = makePlayers(8);
    const input: PairingInput = {
      players,
      gameHistory: [],
      controls: {
        forbiddenPairs: [["p1", "p5"]],
        clubGroups: [["p1", "p2", "p3", "p4"], ["p5", "p6", "p7", "p8"]],
        initialColor: "W",
        totalRounds: 7,
      },
    };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf);

    expect(arePairedTogether(output, "p1", "p5")).toBe(false);
    const club1 = new Set(["p1", "p2", "p3", "p4"]);
    for (const p of output.pairings) {
      expect(club1.has(p.white) && club1.has(p.black)).toBe(false);
    }
    expect(output.pairings[0].white).toBe("p1");
  });

  it.skipIf(!available)("withdrawn + forbidden pair both respected", async () => {
    const players = makePlayers(8, { withdrawn: [0] }); // p1 withdrawn
    const input: PairingInput = {
      players,
      gameHistory: [simulateRound(players, 0)],
      controls: {
        forbiddenPairs: [["p2", "p3"]],
        totalRounds: 5,
      },
    };
    const trf = pairingInputToTrf(input, 2);
    const output = await runBbp(trf);

    const paired = getPairedPlayerIds(output);
    expect(paired.has("p1")).toBe(false); // withdrawn
    expect(arePairedTogether(output, "p2", "p3")).toBe(false); // forbidden
  });
});

// ─── Odd players (bye handling) ─────────────────────────────

describe("Odd player count — bbpPairings", async () => {
  const available = await hasBbp();

  it.skipIf(!available)("9 players: produces 4 pairings + 1 bye", async () => {
    const players = makePlayers(9);
    const input: PairingInput = { players, gameHistory: [], controls: { totalRounds: 5 } };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf);
    expect(output.pairings.length).toBe(4);
    expect(output.byes.length).toBe(1);
  });
});

// ─── Minimal tournaments ────────────────────────────────────

describe("Minimal tournaments — bbpPairings", async () => {
  const available = await hasBbp();

  it.skipIf(!available)("2 players: produces 1 pairing, 0 byes", async () => {
    const players = makePlayers(2);
    const input: PairingInput = { players, gameHistory: [], controls: { totalRounds: 1 } };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf);
    expect(output.pairings.length).toBe(1);
    expect(output.byes.length).toBe(0);
  });

  it.skipIf(!available)("3 players, 2 rounds: bye rotates between players", async () => {
    const players = makePlayers(3);
    const r1Input: PairingInput = { players, gameHistory: [], controls: { totalRounds: 3 } };
    const trf1 = pairingInputToTrf(r1Input, 1);
    const r1 = await runBbp(trf1);
    expect(r1.pairings.length).toBe(1);
    expect(r1.byes.length).toBe(1);
    const byeR1 = r1.byes[0].player;

    // Build R1 history
    const gameHistory = [
      ...r1.pairings.map((p) => ({ white: p.white, black: p.black, result: 0.5 })),
      { white: byeR1, black: "", result: 1 },
    ];

    const r2Input: PairingInput = { players, gameHistory: [gameHistory], controls: { totalRounds: 3 } };
    const trf2 = pairingInputToTrf(r2Input, 2);
    const r2 = await runBbp(trf2);
    expect(r2.byes.length).toBe(1);
    // Bye player in R2 should NOT be the same as R1 (FIDE rule)
    expect(r2.byes[0].player).not.toBe(byeR1);
  });
});

// ─── Burstein algorithm ─────────────────────────────────────

describe("Burstein algorithm — bbpPairings", async () => {
  const available = await hasBbp();

  it.skipIf(!available)("--burstein produces valid pairings for 8 players", async () => {
    const players = makePlayers(8);
    const input: PairingInput = { players, gameHistory: [], controls: { totalRounds: 5 } };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf, "burstein");
    expect(output.pairings.length).toBe(4);
    expect(output.byes.length).toBe(0);
  });

  it.skipIf(!available)("--burstein + Baku + forbidden pair: all constraints respected", async () => {
    const players = makePlayers(16);
    const input: PairingInput = {
      players,
      gameHistory: [],
      controls: {
        accelerationType: "BAKU",
        totalRounds: 7,
        forbiddenPairs: [["p1", "p16"]],
      },
    };
    const trf = pairingInputToTrf(input, 1);
    const output = await runBbp(trf, "burstein");
    expect(output.pairings.length).toBe(8);
    expect(arePairedTogether(output, "p1", "p16")).toBe(false);
  });
});

// ─── Team pairing ───────────────────────────────────────────

describe("Team pairing — bbpPairings", async () => {
  const available = await hasBbp();

  it.skipIf(!available)("4 teams, round 1: produces 2 team pairings", async () => {
    const teams: PairingPlayer[] = [
      { id: "t1", rating: 2300 },
      { id: "t2", rating: 2200 },
      { id: "t3", rating: 2100 },
      { id: "t4", rating: 2000 },
    ];
    const input: PairingInput = { players: teams, gameHistory: [], controls: { totalRounds: 3 } };
    const scores = new Map([["t1", 0], ["t2", 0], ["t3", 0], ["t4", 0]]);
    const trf = teamPairingInputToTrf(input, 1, scores);
    const output = await runBbp(trf);
    expect(output.pairings.length).toBe(2);
  });
});

// ─── Comparative: bbpPairings vs JaVaFo ─────────────────────

describe("Comparative: both engines produce valid pairings", async () => {
  const bbp = await hasBbp();
  const jfo = await hasJavafo();
  const both = bbp && jfo;

  it.skipIf(!both)("same 8-player tournament: both produce valid output", async () => {
    const players = makePlayers(8);
    const input: PairingInput = { players, gameHistory: [], controls: { totalRounds: 5 } };
    const trf = pairingInputToTrf(input, 1);

    const bbpOutput = await runBbp(trf);
    const jfoOutput = await runJavafo(trf);

    // Both should have 4 pairings, 0 byes
    expect(bbpOutput.pairings.length).toBe(4);
    expect(jfoOutput.pairings.length).toBe(4);
    expect(bbpOutput.byes.length).toBe(0);
    expect(jfoOutput.byes.length).toBe(0);

    // Both should use all 8 players
    expect(getPairedPlayerIds(bbpOutput).size).toBe(8);
    expect(getPairedPlayerIds(jfoOutput).size).toBe(8);

    // No self-pairings in either
    for (const p of [...bbpOutput.pairings, ...jfoOutput.pairings]) {
      expect(p.white).not.toBe(p.black);
    }
  });

  it.skipIf(!both)("same tournament with forbidden pairs: both respect constraints", async () => {
    const players = makePlayers(8);
    const input: PairingInput = {
      players,
      gameHistory: [],
      controls: { forbiddenPairs: [["p1", "p2"]], totalRounds: 5 },
    };
    const trf = pairingInputToTrf(input, 1);

    const bbpOutput = await runBbp(trf);
    const jfoOutput = await runJavafo(trf);

    expect(arePairedTogether(bbpOutput, "p1", "p2")).toBe(false);
    expect(arePairedTogether(jfoOutput, "p1", "p2")).toBe(false);
  });
});

// ─── Half-point bye ─────────────────────────────────────────

describe("Half-point bye in game history — bbpPairings", async () => {
  const available = await hasBbp();

  it.skipIf(!available)("accepts TRF with H (half-point bye) in history", async () => {
    const players = makePlayers(5);
    // R1: p1-p5, p2-p4, p3 gets half-point bye
    const gameHistory: PastGame[][] = [
      [
        { white: "p1", black: "p5", result: 1 },
        { white: "p2", black: "p4", result: 0.5 },
        { white: "p3", black: "", result: 0.5 }, // half-point bye
      ],
    ];
    const input: PairingInput = { players, gameHistory, controls: { totalRounds: 5 } };
    const trf = pairingInputToTrf(input, 2);
    const output = await runBbp(trf);
    expect(output.pairings.length + output.byes.length).toBeGreaterThanOrEqual(3); // 5 players = 2 pairings + 1 bye
  });
});
