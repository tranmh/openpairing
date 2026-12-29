/**
 * restoreTournamentFromBackup onto a test copy (docs/plans/arbiter-flexibility.md,
 * Phase 6). A backup carries the visibility of the tournament it was taken
 * from (PUBLISHED when absent) but never `isTestCopy`: restoring the
 * original's backup into its test copy would otherwise make the copy
 * PUBLISHED. The restore keeps a test copy DRAFT; a real tournament takes the
 * backup's visibility as before.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import type { BackupPayload } from "@/lib/validations/backup";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/backup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/backup")>()),
  healStagesAfterRestore: vi.fn(async () => undefined),
}));

import { restoreTournamentFromBackup } from "@/lib/backup-restore";

const updates: Array<Record<string, unknown>> = [];
let targetIsTestCopy = false;

const tx = new Proxy({ $queryRaw: async () => [] } as Record<string, unknown>, {
  get(target, model) {
    if (typeof model !== "string") return undefined;
    if (model in target) return target[model];
    return new Proxy(
      {},
      {
        get(_d, method) {
          return async (args?: { data?: Record<string, unknown> }) => {
            if (model === "tournament" && method === "update") {
              updates.push(args?.data ?? {});
              return { id: "t1", isTestCopy: targetIsTestCopy, ...args?.data };
            }
            return { id: `${model}-1` };
          };
        },
      },
    );
  },
});

const client = {
  $transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
} as unknown as PrismaClient;

const payload = {
  tournament: { name: "Open", type: "SWISS", status: "SETUP", rounds: 5, visibility: "PUBLISHED" },
  players: [],
  rounds: [],
} as unknown as BackupPayload;

beforeEach(() => {
  updates.length = 0;
});

describe("restoreTournamentFromBackup — visibility of a test copy", () => {
  test("a test copy stays DRAFT after restoring a PUBLISHED backup", async () => {
    targetIsTestCopy = true;
    await restoreTournamentFromBackup(client, "t1", payload);
    expect(updates.at(-1)).toMatchObject({ visibility: "DRAFT" });
  });

  test("a real tournament takes the backup's visibility", async () => {
    targetIsTestCopy = false;
    await restoreTournamentFromBackup(client, "t1", payload);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ visibility: "PUBLISHED" });
  });
});
