/**
 * The completion clock (`Tournament.completedAt`, the clock of the
 * tournament-completed mail) and the writers of `Tournament.status` that did
 * not keep it (final review, finding 3). The rule: every write of the status
 * that results in a status other than COMPLETED clears `completedAt` in the
 * same write; an import or a restore that results in COMPLETED never stamps
 * it and clears a stale one (an imported completion is not mailed).
 *
 * Scenario: finished natively on Monday (stamped) → on Tuesday an earlier
 * backup is restored (IN_PROGRESS, the Monday stamp still there) → on
 * Wednesday an import lands on COMPLETED without a stamp of its own → the
 * cron mails for an import, with Monday's clock.
 *
 * The SWT update (`overwriteTournamentFromSwt`) writes its status in a data
 * literal the ESLint rule `tournament-status/completed-at-with-status` checks
 * (src/lib/tournament-status-lint.mjs); its behaviour needs the real
 * database (`src/lib/ingest/__tests__/overwrite.integration.test.ts`).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";
import type { PrismaClient, Stage, Tournament } from "@/generated/prisma/client";
import type { BackupPayload } from "@/lib/validations/backup";
import type { BlockInstance } from "@/lib/blocks/response";

vi.mock("@/lib/db", () => ({
  db: { $transaction: async (cb: (t: unknown) => unknown) => cb(tx) },
}));
vi.mock("@/lib/backup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/backup")>()),
  healStagesAfterRestore: vi.fn(async () => undefined),
}));
vi.mock("@/lib/validations/tournament", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/validations/tournament")>()),
  tournamentFormSchema: { parse: (x: unknown) => x },
}));
vi.mock("@/lib/validations/tournament-data", () => ({
  toTournamentDbData: (x: { name: string }) => ({ name: x.name, publicSlug: "slug" }),
}));
vi.mock("@/lib/tournament-status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tournament-status")>()),
  syncTournamentStatus: vi.fn(async () => null),
}));
vi.mock("@/lib/arbiter/upsert-alias", () => ({ upsertArbiterAlias: vi.fn(async () => undefined) }));

/** Every `tournament.update` data, in order; any other call answers a row. */
const updates: Record<string, unknown>[] = [];
const tx: Record<string, unknown> = new Proxy({ $queryRaw: async () => [] } as Record<string, unknown>, {
  get(target, model) {
    if (typeof model !== "string") return undefined;
    if (model in target) return target[model];
    return new Proxy(
      {},
      {
        get(_d, method) {
          return async (args?: { data?: Record<string, unknown> }) => {
            if (model === "tournament" && (method === "update" || method === "updateMany")) {
              updates.push(args?.data ?? {});
              return { id: "t1", publicSlug: "slug", isTestCopy: false, ...args?.data };
            }
            if (method === "findMany") return [];
            return { id: `${model}-1`, publicSlug: "slug" };
          };
        },
      },
    );
  },
});

import { restoreTournamentFromBackup } from "@/lib/backup-restore";
import { refreshTrfImportInput } from "@/lib/ingest/persist";
import { simulateGenerationOverrides } from "@/lib/pairing/round-generation/overrides";

/** The data objects of the updates that wrote the status. */
const statusWrites = () => updates.filter((d) => "status" in d);

beforeEach(() => {
  updates.length = 0;
});

describe("every status write that leaves COMPLETED (or never reaches it) clears completedAt", () => {
  test("accepting TOURNAMENT_COMPLETED at round generation: IN_PROGRESS with completedAt cleared", () => {
    const { steps } = simulateGenerationOverrides({
      tournament: { id: "t1", status: "COMPLETED", rounds: 5 } as Tournament,
      activeStage: { id: "s0", rounds: 5 } as Stage,
      isMultiStage: false,
      overrides: [{ code: "TOURNAMENT_COMPLETED" } as BlockInstance],
      nextRoundNumber: 6,
    });
    expect(steps[0].tournamentData).toEqual({ status: "IN_PROGRESS", completedAt: null });
  });
});

describe("an import or a restore never stamps completedAt and clears a stale one", () => {
  const client = { $transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx) } as unknown as PrismaClient;
  const backup = (status: string) =>
    ({
      tournament: { name: "Open", type: "SWISS", status, rounds: 5, visibility: "PUBLISHED" },
      players: [],
      rounds: [],
    }) as unknown as BackupPayload;

  test.each(["IN_PROGRESS", "COMPLETED", "SETUP"])("in-place backup restore to %s", async (status) => {
    await restoreTournamentFromBackup(client, "t1", backup(status));
    expect(statusWrites()).toEqual([expect.objectContaining({ status, completedAt: null })]);
  });

  test.each(["IN_PROGRESS", "COMPLETED"])("TRF re-sync to %s", async (status) => {
    await refreshTrfImportInput(
      "t1",
      { tournament: { name: "Re-synced" }, players: [], rounds: [], inferredStatus: status, warnings: [] } as never,
      { sourceContentHash: "h" },
    );
    expect(statusWrites()).toEqual([expect.objectContaining({ status, completedAt: null })]);
  });
});
