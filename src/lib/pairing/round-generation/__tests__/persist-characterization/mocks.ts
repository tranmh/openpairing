/**
 * `vi.mock` bodies of the persist characterization
 * (docs/plans/entropy-refactoring-round-2.md, Issue 2, step 0). Every family
 * file mocks the same boundaries; `vi.mock` is hoisted per file, so each file
 * lists the calls and takes the bodies from here with a dynamic import:
 *
 *   vi.mock("@/lib/audit", async () => (await import("./mocks")).auditMock());
 *
 * This module imports nothing from the application (a mock factory that
 * pulled in `@/lib/db` would wait on itself).
 *
 * The side effects after the commit become log entries of the shared
 * recorder, in the order they happen:
 *
 *   notifyRoundPublished ["round-2"]
 *   logAudit ROUND_GENERATED (no tx) [{"entity":…,"meta":…}]
 *   engine.generatePairings
 */
import { vi } from "vitest";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";

/** `next/server`: `NextResponse.json` → `{ body, status }`. */
export function nextServerMock() {
  return {
    NextResponse: {
      json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
    },
  };
}

/** `@/lib/audit`: every entry as a log line, with its client (`tx` / `no tx`) and payload. */
export function auditMock() {
  return {
    logAudit: vi.fn(async (args: Record<string, unknown>, client?: unknown) => {
      const { type, entity, meta, before, after } = args;
      recorder.record(`logAudit ${String(type)} (${recorder.isTx(client) ? "tx" : "no tx"})`, [
        { entity, meta, before, after },
      ]);
    }),
    userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
  };
}

/** `@/lib/notify/round-published`: the pairing-published notification as a log line. */
export function roundPublishedMock() {
  return {
    notifyRoundPublished: vi.fn(async (roundId: string) => {
      recorder.record("notifyRoundPublished", [roundId]);
    }),
  };
}

/** `@/lib/chess960/draw`: a fixed starting position (518, the classical one). */
export function drawMock() {
  return { drawSp: vi.fn(() => 518) };
}

let rowSeq = 0;

/** `@/lib/row-id`: `newRowId` counts (`row-1`, `row-2`, …); `createManyInChunks` stays real. */
export function rowIdMock(actual: Record<string, unknown>) {
  return { ...actual, newRowId: vi.fn(() => `row-${++rowSeq}`) };
}

export function resetRowIds(): void {
  rowSeq = 0;
}

/** What the fake pairing engine answers next (Swiss and Swiss team). */
export interface EngineOutput {
  pairings: { white: string; black: string }[];
  byes: { player: string }[];
}

let engineOutput: EngineOutput = { pairings: [], byes: [] };

export function setEngineOutput(output: EngineOutput): void {
  engineOutput = output;
}

/**
 * `@/lib/pairing/engine`: no binary. Both entry points record that they ran
 * (the input is the converter's, pinned elsewhere) and answer
 * `setEngineOutput`'s pairing.
 */
export function engineMock() {
  const engine = {
    generatePairings: vi.fn(async () => {
      recorder.record("engine.generatePairings");
      return structuredClone(engineOutput);
    }),
    generatePairingsWithTrf: vi.fn(async () => {
      recorder.record("engine.generatePairingsWithTrf");
      return structuredClone(engineOutput);
    }),
  };
  return { getPairingEngine: vi.fn(() => engine) };
}
