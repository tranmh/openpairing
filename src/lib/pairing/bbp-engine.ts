import { execFile } from "node:child_process";
import { writeFile, readFile, unlink, access } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import type {
  PairingEngine,
  PairingInput,
  PairingOutput,
} from "./types";
import { pairingInputToTrf, teamPairingInputToTrf, buildReverseIdMap } from "./trf-writer";
import { collectWithdrawnPairingNumbers, parsePairingOutput } from "./output-parser";

const EXIT_MESSAGES: Record<number, string> = {
  1: "No valid pairing exists for this round. This can happen when too many constraints (forbidden pairs, club protection) make it impossible to pair all players, or when all possible opponents have already been faced.",
  2: "Unexpected error in pairing engine",
  3: "Invalid pairing request: the tournament data is malformed. Check that all players have valid ratings and the tournament configuration is complete.",
  4: "The number of players exceeds the pairing engine's capacity.",
  5: "File access error in pairing engine",
};

const TIMEOUT_MS = 60_000;

/**
 * Resolve the path to the bbpPairings binary.
 * Checks BBP_PAIRINGS_PATH env var first, then bin/ relative to project root.
 */
function getBinaryPath(): string {
  if (process.env.BBP_PAIRINGS_PATH) {
    return process.env.BBP_PAIRINGS_PATH;
  }
  const ext = process.platform === "win32" ? ".exe" : "";
  return join(process.cwd(), "bin", `bbpPairings${ext}`);
}

/**
 * Run bbpPairings as a child process.
 *
 * The TRF files are named relative to their directory, which is the child's
 * working directory: the Windows bbpPairings.exe opens no path with
 * non-ASCII letters (exit 5), and the temporary directory is under the user
 * profile — a user name such as "Jürgen" (docs/plans/offline-single-binary.md,
 * Phase 2). The working directory itself is handed over through the
 * operating system's Unicode API, so it may contain any letter.
 */
function runBbpPairings(
  binaryPath: string,
  inputPath: string,
  outputPath: string,
  algorithm: "DUTCH" | "BURSTEIN" = "DUTCH"
): Promise<void> {
  const algoFlag = algorithm === "BURSTEIN" ? "--burstein" : "--dutch";
  return new Promise((resolve, reject) => {
    const child = execFile(
      binaryPath,
      [algoFlag, basename(inputPath), "-p", basename(outputPath)],
      { timeout: TIMEOUT_MS, cwd: dirname(inputPath) },
      (error, _stdout, stderr) => {
        if (error) {
          const code = (error as NodeJS.ErrnoException & { code?: string | number }).code;
          if (typeof code === "number" && EXIT_MESSAGES[code]) {
            // Include stderr detail from bbpPairings when available
            const detail = stderr?.trim().replace(/^Error while parsing [^:]+:\s*/, "");
            const message = detail
              ? `${EXIT_MESSAGES[code]} (${detail})`
              : EXIT_MESSAGES[code];
            reject(new Error(message));
            return;
          }
          if (error.killed) {
            reject(new Error("Pairing engine timed out"));
            return;
          }
          reject(
            new Error(stderr?.trim() || error.message || "Pairing engine failed")
          );
          return;
        }
        resolve();
      }
    );
    child.on("exit", (code) => {
      if (code && code !== 0 && EXIT_MESSAGES[code]) {
        reject(new Error(EXIT_MESSAGES[code]));
      }
    });
  });
}

export class BbpPairingsEngine implements PairingEngine {
  async generatePairings(input: PairingInput): Promise<PairingOutput> {
    const binaryPath = getBinaryPath();

    try {
      await access(binaryPath);
    } catch {
      throw new Error(
        "bbpPairings binary not found — run `npm run install-bbp`"
      );
    }

    const targetRound = input.gameHistory.length + 1;
    const trfContent = pairingInputToTrf(input, targetRound);

    const id = randomUUID();
    const inputPath = join(tmpdir(), `bbp-input-${id}.trf`);
    const outputPath = join(tmpdir(), `bbp-output-${id}.trf`);

    try {
      // mode 0o600 — TRF files in tmpdir() carry full tournament rosters
      // (names, ratings, federations). The default umask leaves them
      // world-readable, so any co-tenant on a shared host can read them
      // mid-pairing. Restricting to owner-only closes that gap.
      await writeFile(inputPath, trfContent, { encoding: "utf-8", mode: 0o600 });
      await runBbpPairings(binaryPath, inputPath, outputPath, input.controls?.algorithm);

      const outputContent = await readFile(outputPath, "utf-8");
      const reverseIdMap = buildReverseIdMap(input.players);
      const withdrawnNumbers = collectWithdrawnPairingNumbers(input.players);
      return parsePairingOutput(outputContent, reverseIdMap, input.players.length, withdrawnNumbers);
    } catch (err) {
      console.error("[bbpPairings] Failed for round", targetRound, "— TRF input:\n" + trfContent);
      throw err;
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  }

  async generatePairingsWithTrf(
    input: PairingInput,
    cumulativeScores: Map<string, number>
  ): Promise<PairingOutput> {
    const binaryPath = getBinaryPath();

    try {
      await access(binaryPath);
    } catch {
      throw new Error(
        "bbpPairings binary not found — run `npm run install-bbp`"
      );
    }

    const targetRound = input.gameHistory.length + 1;
    const trfContent = teamPairingInputToTrf(input, targetRound, cumulativeScores);

    const id = randomUUID();
    const inputPath = join(tmpdir(), `bbp-input-${id}.trf`);
    const outputPath = join(tmpdir(), `bbp-output-${id}.trf`);

    try {
      // mode 0o600 — TRF files in tmpdir() carry full tournament rosters
      // (names, ratings, federations). The default umask leaves them
      // world-readable, so any co-tenant on a shared host can read them
      // mid-pairing. Restricting to owner-only closes that gap.
      await writeFile(inputPath, trfContent, { encoding: "utf-8", mode: 0o600 });
      await runBbpPairings(binaryPath, inputPath, outputPath, input.controls?.algorithm);

      const outputContent = await readFile(outputPath, "utf-8");
      const reverseIdMap = buildReverseIdMap(input.players);
      const withdrawnNumbers = collectWithdrawnPairingNumbers(input.players);
      return parsePairingOutput(outputContent, reverseIdMap, input.players.length, withdrawnNumbers);
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  }
}

