/**
 * Mock body for `@/lib/audit`: `logAudit` (a `vi.fn` that resolves to
 * `undefined`) and `userActor` (a `vi.fn` returning a fixed actor). This is the
 * shape most route tests hand-write. Use it with a dynamic import inside the
 * factory — `vi.mock` is hoisted above the file's imports:
 *
 *   vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
 *
 * The default actor `{ kind: "USER", id: "u1" }` is the one most existing mocks
 * return; tests that assert on another one pass it:
 *
 *   vi.mock("@/lib/audit", async () =>
 *     (await import("@/test/mocks/audit")).auditMock({ actor: { kind: "USER", userId: "u1" } }),
 *   );
 *
 * Read the mocks back with `vi.mocked(logAudit)` after importing `logAudit`
 * from `@/lib/audit`. Other exports (`portalActor`, `systemActor`, the
 * registry) are not defined: a test whose code needs them writes its own mock.
 */
import { vi } from "vitest";

export interface AuditMockOptions {
  /** What `userActor()` returns. */
  actor?: unknown;
}

export function auditMock({ actor = { kind: "USER", id: "u1" } }: AuditMockOptions = {}) {
  return {
    logAudit: vi.fn(async (..._args: unknown[]): Promise<void> => undefined),
    userActor: vi.fn((..._args: unknown[]) => actor),
  };
}
