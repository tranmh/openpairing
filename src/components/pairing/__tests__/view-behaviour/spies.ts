/**
 * The module mocks every view-behaviour test installs (`vi.mock` is hoisted
 * above imports, so each factory imports this module itself):
 *
 *   vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
 *   vi.mock("sonner", async () => (await import("./view-behaviour/spies")).sonnerModule());
 *   vi.mock("next/navigation", async () => (await import("./view-behaviour/spies")).navigationModule());
 *   vi.mock("next-intl", async () => (await import("./view-behaviour/spies")).intlModule());
 *
 * Kept free of other imports, so a factory never waits on a module that is
 * itself still loading.
 */
import { vi } from "vitest";

/** `toast.*` of sonner: every call is what the arbiter saw. */
export const toast = {
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
  message: vi.fn(),
};

/** `useRouter()` of next/navigation. */
export const router = {
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  back: vi.fn(),
  prefetch: vi.fn(),
};

export function sonnerModule() {
  return { toast, Toaster: () => null };
}

export function navigationModule() {
  return {
    useRouter: () => router,
    usePathname: () => "/tournaments/t1/pairings",
    useSearchParams: () => new URLSearchParams(),
  };
}

/**
 * A translator that returns `namespace.key`, plus its params as JSON when
 * given — so a toast's interpolated values are visible to the test
 * (`pairing.manualRound.created{"roundNumber":3}`).
 */
export function translate(namespace: string | undefined, key: string, params?: Record<string, unknown>): string {
  return `${namespace ? `${namespace}.` : ""}${key}${params ? JSON.stringify(params) : ""}`;
}

export function intlModule() {
  return {
    useTranslations: (namespace?: string) => (key: string, params?: Record<string, unknown>) =>
      translate(namespace, key, params),
    useLocale: () => "en",
    // The match facts line of a league division formats its dates (UTC, ISO: stable).
    useFormatter: () => ({ dateTime: (d: Date) => d.toISOString() }),
    NextIntlClientProvider: ({ children }: { children: unknown }) => children,
  };
}

/** Reset every spy (call in `beforeEach`). */
export function resetSpies(): void {
  for (const fn of [...Object.values(toast), ...Object.values(router)]) fn.mockReset();
}
