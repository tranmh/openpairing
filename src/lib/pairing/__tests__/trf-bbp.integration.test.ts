import { describe, it, expect } from "vitest";
import { pairingInputToTrf, teamPairingInputToTrf } from "../trf-writer";
import { writeFile, unlink, readFile, access } from "fs/promises";
import { execFile, execFileSync } from "child_process";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";
import type { PairingInput } from "../types";

const BBP_PATH = join(process.cwd(), "bin", "bbpPairings");
const JAVAFO_PATH = join(process.cwd(), "bin", "javafo.jar");

async function bbpExists(): Promise<boolean> {
  try {
    await access(BBP_PATH);
    return true;
  } catch {
    return false;
  }
}

async function javafoExists(): Promise<boolean> {
  try {
    await access(JAVAFO_PATH);
    // Also check java is available
    execFileSync("java", ["-version"], { stdio: "pipe", timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

function runBbp(inputPath: string, outputPath: string): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    execFile(BBP_PATH, ["--dutch", inputPath, "-p", outputPath], { timeout: 10000 }, (error, _stdout, stderr) => {
      const code = error ? (error as NodeJS.ErrnoException & { code?: number }).code ?? 1 : 0;
      resolve({ code: typeof code === "number" ? code : 1, stderr: stderr ?? "" });
    });
  });
}

function runJavafo(inputPath: string, outputPath: string): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    execFile("java", ["-jar", JAVAFO_PATH, inputPath, "-p", outputPath], { timeout: 15000 }, (error, _stdout, stderr) => {
      resolve({ code: error ? 1 : 0, stderr: stderr ?? "" });
    });
  });
}

describe("TRF + bbpPairings integration — withdrawn player", async () => {
  const hasBbp = await bbpExists();

  it.skipIf(!hasBbp)("generates valid TRF for 4 players with 1 withdrawn after 1 round", async () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000, withdrawn: true },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        [
          { white: "p1", black: "p4", result: 1 },
          { white: "p2", black: "p3", result: 0.5 },
        ],
      ],
      controls: { totalRounds: 3 },
    };

    const trf = pairingInputToTrf(input, 2);
    const id = randomUUID();
    const inputPath = join(tmpdir(), `trf-test-${id}.trf`);
    const outputPath = join(tmpdir(), `trf-out-${id}.trf`);

    try {
      await writeFile(inputPath, trf);
      const { code, stderr } = await runBbp(inputPath, outputPath);
      expect(code, `bbpPairings failed with code ${code}: ${stderr}`).toBe(0);

      const output = await readFile(outputPath, "utf-8");
      // Output format: first line = number of pairings, then "white black" per line
      // p1 is withdrawn, 3 active players = 1 match + 1 bye
      const lines = output.trim().split("\n");
      const numPairings = parseInt(lines[0]);
      expect(numPairings).toBeGreaterThanOrEqual(1);
      // Player 1 (pairing number 1) should NOT appear in any pairing
      for (let i = 1; i <= numPairings; i++) {
        const [w, b] = lines[i].split(" ").map(Number);
        expect(w, "Withdrawn player 1 should not be paired as white").not.toBe(1);
        expect(b, "Withdrawn player 1 should not be paired as black").not.toBe(1);
      }
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  });

  it.skipIf(!hasBbp)("generates valid TRF for 16 players with 1 withdrawn after 3 rounds", async () => {
    // Simulate the exact scenario the user reported
    const players = Array.from({ length: 16 }, (_, i) => ({
      id: `p${i + 1}`,
      rating: 2620 - i * 25,
      ...(i === 0 ? { withdrawn: true } : {}), // p1 withdrawn
    }));

    // Generate 3 rounds of history with simple rotation pairing
    const gameHistory = [];
    for (let r = 0; r < 3; r++) {
      const games = [];
      for (let i = 0; i < 8; i++) {
        const w = (r * 3 + i * 2) % 16;
        const b = (r * 3 + i * 2 + 1) % 16;
        games.push({
          white: `p${w + 1}`,
          black: `p${b + 1}`,
          result: i % 3 === 0 ? 1 : i % 3 === 1 ? 0.5 : 0,
        });
      }
      gameHistory.push(games);
    }

    const input: PairingInput = {
      players,
      gameHistory,
      controls: { totalRounds: 7 },
    };

    const trf = pairingInputToTrf(input, 4);
    const id = randomUUID();
    const inputPath = join(tmpdir(), `trf-test-${id}.trf`);
    const outputPath = join(tmpdir(), `trf-out-${id}.trf`);

    try {
      await writeFile(inputPath, trf);
      const { code, stderr } = await runBbp(inputPath, outputPath);
      expect(code, `bbpPairings failed with code ${code}: ${stderr}\n\nTRF:\n${trf}`).toBe(0);

      const output = await readFile(outputPath, "utf-8");
      const lines = output.trim().split("\n");
      const numPairings = parseInt(lines[0]);
      // Player 1 (withdrawn) should not be in any pairing
      for (let i = 1; i <= numPairings; i++) {
        const [w, b] = lines[i].split(" ").map(Number);
        expect(w, "Withdrawn player 1 should not be paired").not.toBe(1);
        expect(b, "Withdrawn player 1 should not be paired").not.toBe(1);
      }
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  });
});

// ─── JaVaFo integration ─────────────────────────────────────

describe("TRF + JaVaFo integration — withdrawn player", async () => {
  const hasJavafo = await javafoExists();

  it.skipIf(!hasJavafo)("generates valid TRF for 4 players with 1 withdrawn after 1 round", async () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000, withdrawn: true },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        [
          { white: "p1", black: "p4", result: 1 },
          { white: "p2", black: "p3", result: 0.5 },
        ],
      ],
      controls: { totalRounds: 3 },
    };

    const trf = pairingInputToTrf(input, 2);
    const id = randomUUID();
    const inputPath = join(tmpdir(), `javafo-test-${id}.trf`);
    const outputPath = join(tmpdir(), `javafo-out-${id}.trf`);

    try {
      await writeFile(inputPath, trf);
      const { code, stderr } = await runJavafo(inputPath, outputPath);
      expect(code, `JaVaFo failed: ${stderr}`).toBe(0);

      const output = await readFile(outputPath, "utf-8");
      const lines = output.trim().split("\n");
      const numPairings = parseInt(lines[0]);
      expect(numPairings).toBeGreaterThanOrEqual(1);
      for (let i = 1; i <= numPairings; i++) {
        const [w, b] = lines[i].split(" ").map(Number);
        expect(w, "Withdrawn player 1 should not be paired as white").not.toBe(1);
        expect(b, "Withdrawn player 1 should not be paired as black").not.toBe(1);
      }
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  });

  it.skipIf(!hasJavafo)("generates valid TRF for 16 players with 1 withdrawn after 3 rounds", async () => {
    const players = Array.from({ length: 16 }, (_, i) => ({
      id: `p${i + 1}`,
      rating: 2620 - i * 25,
      ...(i === 0 ? { withdrawn: true } : {}),
    }));

    const gameHistory = [];
    for (let r = 0; r < 3; r++) {
      const games = [];
      for (let i = 0; i < 8; i++) {
        const w = (r * 3 + i * 2) % 16;
        const b = (r * 3 + i * 2 + 1) % 16;
        games.push({
          white: `p${w + 1}`,
          black: `p${b + 1}`,
          result: i % 3 === 0 ? 1 : i % 3 === 1 ? 0.5 : 0,
        });
      }
      gameHistory.push(games);
    }

    const input: PairingInput = {
      players,
      gameHistory,
      controls: { totalRounds: 7 },
    };

    const trf = pairingInputToTrf(input, 4);
    const id = randomUUID();
    const inputPath = join(tmpdir(), `javafo-test-${id}.trf`);
    const outputPath = join(tmpdir(), `javafo-out-${id}.trf`);

    try {
      await writeFile(inputPath, trf);
      const { code, stderr } = await runJavafo(inputPath, outputPath);
      expect(code, `JaVaFo failed: ${stderr}\n\nTRF:\n${trf}`).toBe(0);

      const output = await readFile(outputPath, "utf-8");
      const lines = output.trim().split("\n");
      const numPairings = parseInt(lines[0]);
      for (let i = 1; i <= numPairings; i++) {
        const [w, b] = lines[i].split(" ").map(Number);
        expect(w, "Withdrawn player 1 should not be paired").not.toBe(1);
        expect(b, "Withdrawn player 1 should not be paired").not.toBe(1);
      }
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  });
});

// ─── bbpPairings: team withdrawn ─────────────────────────────

describe("TRF + bbpPairings integration — withdrawn team", async () => {
  const hasBbp = await bbpExists();

  it.skipIf(!hasBbp)("generates valid TRF for 4 teams with 1 withdrawn after 1 round", async () => {
    const input: PairingInput = {
      players: [
        { id: "t1", rating: 2300, withdrawn: true },
        { id: "t2", rating: 2200 },
        { id: "t3", rating: 2100 },
        { id: "t4", rating: 2000 },
      ],
      gameHistory: [
        [
          { white: "t1", black: "t4", result: 1 },
          { white: "t2", black: "t3", result: 0.5 },
        ],
      ],
      controls: { totalRounds: 3 },
    };

    const scores = new Map([["t1", 1], ["t2", 0.5], ["t3", 0.5], ["t4", 0]]);
    const trf = teamPairingInputToTrf(input, 2, scores);
    const id = randomUUID();
    const inputPath = join(tmpdir(), `trf-team-${id}.trf`);
    const outputPath = join(tmpdir(), `trf-team-out-${id}.trf`);

    try {
      await writeFile(inputPath, trf);
      const { code, stderr } = await runBbp(inputPath, outputPath);
      expect(code, `bbpPairings failed: ${stderr}`).toBe(0);

      const output = await readFile(outputPath, "utf-8");
      const lines = output.trim().split("\n");
      const numPairings = parseInt(lines[0]);
      for (let i = 1; i <= numPairings; i++) {
        const [w, b] = lines[i].split(" ").map(Number);
        expect(w, "Withdrawn team 1 should not be paired").not.toBe(1);
        expect(b, "Withdrawn team 1 should not be paired").not.toBe(1);
      }
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  });
});

// ─── JaVaFo: team withdrawn ─────────────────────────────────

describe("TRF + JaVaFo integration — withdrawn team", async () => {
  const hasJavafo = await javafoExists();

  it.skipIf(!hasJavafo)("generates valid TRF for 4 teams with 1 withdrawn after 1 round", async () => {
    const input: PairingInput = {
      players: [
        { id: "t1", rating: 2300, withdrawn: true },
        { id: "t2", rating: 2200 },
        { id: "t3", rating: 2100 },
        { id: "t4", rating: 2000 },
      ],
      gameHistory: [
        [
          { white: "t1", black: "t4", result: 1 },
          { white: "t2", black: "t3", result: 0.5 },
        ],
      ],
      controls: { totalRounds: 3 },
    };

    const scores = new Map([["t1", 1], ["t2", 0.5], ["t3", 0.5], ["t4", 0]]);
    const trf = teamPairingInputToTrf(input, 2, scores);
    const id = randomUUID();
    const inputPath = join(tmpdir(), `javafo-team-${id}.trf`);
    const outputPath = join(tmpdir(), `javafo-team-out-${id}.trf`);

    try {
      await writeFile(inputPath, trf);
      const { code, stderr } = await runJavafo(inputPath, outputPath);
      expect(code, `JaVaFo failed: ${stderr}`).toBe(0);

      const output = await readFile(outputPath, "utf-8");
      const lines = output.trim().split("\n");
      const numPairings = parseInt(lines[0]);
      for (let i = 1; i <= numPairings; i++) {
        const [w, b] = lines[i].split(" ").map(Number);
        expect(w, "Withdrawn team 1 should not be paired").not.toBe(1);
        expect(b, "Withdrawn team 1 should not be paired").not.toBe(1);
      }
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  });
});

// ─── bbpPairings: multiple withdrawn + excluded ──────────────

describe("TRF + bbpPairings — multiple withdrawn + excluded", async () => {
  const hasBbp = await bbpExists();

  it.skipIf(!hasBbp)("handles 3 withdrawn out of 8 players after 2 rounds", async () => {
    const players = Array.from({ length: 8 }, (_, i) => ({
      id: `p${i + 1}`,
      rating: 2400 - i * 50,
      ...(i === 0 || i === 2 || i === 4 ? { withdrawn: true } : {}),
    }));

    const gameHistory = [
      [
        { white: "p1", black: "p8", result: 1 },
        { white: "p2", black: "p7", result: 0.5 },
        { white: "p3", black: "p6", result: 0 },
        { white: "p4", black: "p5", result: 1 },
      ],
      [
        { white: "p8", black: "p2", result: 0 },
        { white: "p7", black: "p1", result: 0.5 },
        { white: "p6", black: "p4", result: 0 },
        { white: "p5", black: "p3", result: 1 },
      ],
    ];

    const input: PairingInput = { players, gameHistory, controls: { totalRounds: 5 } };
    const trf = pairingInputToTrf(input, 3);
    const id = randomUUID();
    const inputPath = join(tmpdir(), `trf-multi-${id}.trf`);
    const outputPath = join(tmpdir(), `trf-multi-out-${id}.trf`);

    try {
      await writeFile(inputPath, trf);
      const { code, stderr } = await runBbp(inputPath, outputPath);
      expect(code, `bbpPairings failed: ${stderr}`).toBe(0);

      const output = await readFile(outputPath, "utf-8");
      const lines = output.trim().split("\n");
      const numPairings = parseInt(lines[0]);
      const pairedIds = new Set<number>();
      for (let i = 1; i <= numPairings; i++) {
        const [w, b] = lines[i].split(" ").map(Number);
        pairedIds.add(w);
        if (b !== 0) pairedIds.add(b);
      }
      // Withdrawn players (TRF #1, #3, #5) should NOT be paired
      expect(pairedIds.has(1)).toBe(false);
      expect(pairedIds.has(3)).toBe(false);
      expect(pairedIds.has(5)).toBe(false);
      // Active players should be paired
      expect(pairedIds.has(2)).toBe(true);
      expect(pairedIds.has(4)).toBe(true);
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  });
});
