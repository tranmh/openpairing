/**
 * The module mocks of a DOM test (src/test/dom/index.tsx). `vi.mock` is
 * hoisted above imports, so each factory imports this module itself:
 *
 *   vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
 *   vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
 *   vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
 *
 * Kept free of other imports, so a factory never waits on a module that is
 * itself still loading. The spies are reset before every test by
 * src/test/dom/index.tsx.
 */
import { vi } from "vitest";

/** `toast.*` of sonner: every call is what the user saw. */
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
    useParams: () => ({}),
  };
}

/**
 * The text a DOM test sees for a message: `namespace.key`, plus its params as
 * JSON when given (`pairing.manualRound.created{"roundNumber":3}`). Not the
 * real bundles, on purpose: a query by key holds when the copy changes, and a
 * toast's interpolated values stay visible. (The global mock of
 * src/test/setup-intl.ts drops the params, so DOM tests use this one.)
 */
export function translate(namespace: string | undefined, key: string, params?: Record<string, unknown>): string {
  return `${namespace ? `${namespace}.` : ""}${key}${params ? JSON.stringify(params) : ""}`;
}

export function intlModule() {
  const t = (namespace?: string) => {
    const fn = (key: string, params?: Record<string, unknown>) => translate(namespace, key, params);
    // `t.rich` / `t.markup` / `t.has` of next-intl, for components that use them.
    return Object.assign(fn, {
      rich: fn,
      markup: fn,
      raw: (key: string) => translate(namespace, key),
      has: () => true,
    });
  };
  return {
    useTranslations: t,
    useLocale: () => "en",
    useFormatter: () => ({
      dateTime: (d: Date) => d.toISOString(),
      number: (n: number) => String(n),
      relativeTime: (d: Date) => d.toISOString(),
    }),
    NextIntlClientProvider: ({ children }: { children: unknown }) => children,
  };
}

/** Reset every spy (src/test/dom/index.tsx calls it before each test). */
export function resetDomSpies(): void {
  for (const fn of [...Object.values(toast), ...Object.values(router)]) fn.mockReset();
}
