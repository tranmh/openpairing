/**
 * Mock body for `@/lib/notify/notify-admin`: `notifyAdmin`, a `vi.fn` that
 * resolves to `undefined` (no DB dedup, no mail). Use it with a dynamic import
 * inside the factory — `vi.mock` is hoisted above the file's imports:
 *
 *   vi.mock("@/lib/notify/notify-admin", async () =>
 *     (await import("@/test/mocks/notify-admin")).notifyAdminMock(),
 *   );
 *
 * Read it back with `vi.mocked(notifyAdmin)`.
 */
import { vi } from "vitest";

export function notifyAdminMock() {
  return {
    notifyAdmin: vi.fn(async (..._args: unknown[]): Promise<void> => undefined),
  };
}
