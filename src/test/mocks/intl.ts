/**
 * Mock bodies for `next-intl/server`.
 *
 * src/test/setup-intl.ts already mocks `next-intl/server` for every test with
 * a translator that returns `"namespace.key"`. Do not re-mock it with that
 * shape: drop the local `vi.mock` instead.
 *
 * `intlKeyOnly()` is the other common shape: a translator that returns the
 * bare key, whatever the namespace (and ignores params). Use it with a dynamic
 * import inside the factory — `vi.mock` is hoisted above the file's imports,
 * so the factory cannot use a statically imported binding:
 *
 *   vi.mock("next-intl/server", async () => (await import("@/test/mocks/intl")).intlKeyOnly());
 *
 * Like the hand-written mocks it replaces, it defines `getTranslations` only
 * (a `vi.fn`, so `vi.mocked(getTranslations)` works); code under test that
 * calls `getLocale` and the like needs a mock of its own.
 */
import { vi } from "vitest";

export function intlKeyOnly() {
  return {
    getTranslations: vi.fn(async () => (key: string) => key),
  };
}
