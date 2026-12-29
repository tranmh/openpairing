/**
 * Mock body for `@/lib/backup`: `createAutoBackup` only, a `vi.fn` resolving
 * to `result` (default `undefined`, as most hand-written mocks do; pass a
 * backup id or `null` to mimic "backup written" / "auto-backup disabled").
 * Use it with a dynamic import inside the factory — `vi.mock` is hoisted above
 * the file's imports:
 *
 *   vi.mock("@/lib/backup", async () => (await import("@/test/mocks/backup")).backupMock());
 *   vi.mock("@/lib/backup", async () => (await import("@/test/mocks/backup")).backupMock("backup-1"));
 *
 * Read it back with `vi.mocked(createAutoBackup)`. Tests that also need the
 * restore or export helpers of `@/lib/backup` write their own mock.
 */
import { vi } from "vitest";

export function backupMock(result: string | null | undefined = undefined) {
  return {
    createAutoBackup: vi.fn(async (..._args: unknown[]): Promise<string | null | undefined> => result),
  };
}
