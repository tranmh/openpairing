import { vi } from "vitest";

// next-intl v4 supports two call signatures:
//   getTranslations(namespace)
//   getTranslations({ locale, namespace })
// Background callers (crons, fire-and-forget) MUST use the object form so
// the request-scoped headers() lookup is skipped — see src/lib/notify/templates.ts.
// Accept both so neither family of callers shows "[object Object].key" in tests.
function namespaceFrom(
  arg: string | { namespace?: string; locale?: string } | undefined,
): string | undefined {
  if (typeof arg === "string") return arg;
  return arg?.namespace;
}

// Mock next-intl/server for tests
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(
    async (arg?: string | { namespace?: string; locale?: string }) => {
      const namespace = namespaceFrom(arg);
      // Return a function that returns "namespace.key" for debugging,
      // or just "key" if no namespace
      return (key: string) => (namespace ? `${namespace}.${key}` : key);
    },
  ),
  getLocale: vi.fn(async () => "en"),
  getMessages: vi.fn(async () => ({})),
  getRequestConfig: vi.fn((fn: unknown) => fn),
}));

// Mock next-intl client
vi.mock("next-intl", () => ({
  useTranslations: vi.fn((namespace?: string) => {
    return (key: string) => (namespace ? `${namespace}.${key}` : key);
  }),
  useLocale: vi.fn(() => "en"),
  NextIntlClientProvider: ({
    children,
  }: {
    children: React.ReactNode;
  }) => children,
}));
