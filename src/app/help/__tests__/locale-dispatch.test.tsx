/// <reference types="vitest/globals" />
import { describe, it, expect, vi } from "vitest";
import { existsSync } from "fs";
import { join } from "path";

// The first test cold-imports content.ts (~132 KB / 2.8k lines of per-locale
// help copy) after vi.resetModules(). In isolation that transform+import costs
// ~2s, but under the full parallel suite CPU contention pushes it just past the
// 5s default (observed 5.02s) → a flaky timeout. Bump this file's budget so the
// one-time compile of a large module can't trip the gate.
vi.setConfig({ testTimeout: 20000 });

// Most call sites mock next-intl/server in src/test/setup-intl.ts. The default
// mock returns "en", so we use vi.doMock to override per test where needed.
async function loadHelpPage(locale: "de" | "en" | "fr" | "ro" | string) {
  vi.resetModules();
  vi.doMock("next-intl/server", () => ({
    getLocale: vi.fn(async () => locale),
    getTranslations: vi.fn(async (namespace?: string) => {
      return (key: string) => (namespace ? `${namespace}.${key}` : key);
    }),
    getMessages: vi.fn(async () => ({})),
    getRequestConfig: vi.fn((fn: unknown) => fn),
  }));
  return await import("../page");
}

async function loadHelpLayout(locale: "de" | "en" | "fr" | "ro" | string) {
  vi.resetModules();
  vi.doMock("next-intl/server", () => ({
    getLocale: vi.fn(async () => locale),
    getTranslations: vi.fn(async (namespace?: string) => {
      return (key: string) => (namespace ? `${namespace}.${key}` : key);
    }),
    getMessages: vi.fn(async () => ({})),
    getRequestConfig: vi.fn((fn: unknown) => fn),
  }));
  // Stub Navbar so we don't pull in the auth/server-only chain.
  vi.doMock("@/components/nav/navbar", () => ({
    Navbar: () => null,
  }));
  return await import("../layout");
}

describe("/help locale dispatch", () => {
  it("renders German content when locale is de", async () => {
    const mod = await loadHelpPage("de");
    const { contentDe } = await import("../content");
    const result = await mod.default({ searchParams: Promise.resolve({}) });
    // result.props.content should equal contentDe
    expect((result.props as { content: unknown }).content).toBe(contentDe);
  });

  it("renders English content when locale is en", async () => {
    const mod = await loadHelpPage("en");
    const { contentEn } = await import("../content");
    const result = await mod.default({ searchParams: Promise.resolve({}) });
    expect((result.props as { content: unknown }).content).toBe(contentEn);
  });

  it("renders French content when locale is fr", async () => {
    const mod = await loadHelpPage("fr");
    const { contentFr } = await import("../content");
    const result = await mod.default({ searchParams: Promise.resolve({}) });
    expect((result.props as { content: unknown }).content).toBe(contentFr);
  });

  it("renders Romanian content when locale is ro", async () => {
    const mod = await loadHelpPage("ro");
    const { contentRo } = await import("../content");
    const result = await mod.default({ searchParams: Promise.resolve({}) });
    expect((result.props as { content: unknown }).content).toBe(contentRo);
  });

  it("falls back to German content for unknown locales", async () => {
    const mod = await loadHelpPage("es");
    const { contentDe } = await import("../content");
    const result = await mod.default({ searchParams: Promise.resolve({}) });
    expect((result.props as { content: unknown }).content).toBe(contentDe);
  });
});

describe("/help layout metadata", () => {
  it("title is sourced from the pageTitle namespace; description is locale-aware", async () => {
    // The mocked getTranslations returns "${namespace}.${key}" verbatim. The
    // title now flows through buildPageTitle({ page: tPage("help") }), so we
    // only verify the namespace + key being requested. The description still
    // pulls from content.ts (locale-dispatched) and is the meaningful
    // locale-aware assertion here.
    const modDe = await loadHelpLayout("de");
    const metaDe = await modDe.generateMetadata();
    const { contentDe } = await import("../content");
    expect(metaDe.title).toMatchObject({ default: "pageTitle.help" });
    expect(metaDe.description).toBe(contentDe.pageSubtitle);

    const modEn = await loadHelpLayout("en");
    const metaEn = await modEn.generateMetadata();
    const { contentEn } = await import("../content");
    expect(metaEn.description).toBe(contentEn.pageSubtitle);

    const modFr = await loadHelpLayout("fr");
    const metaFr = await modFr.generateMetadata();
    const { contentFr } = await import("../content");
    expect(metaFr.description).toBe(contentFr.pageSubtitle);

    const modRo = await loadHelpLayout("ro");
    const metaRo = await modRo.generateMetadata();
    const { contentRo } = await import("../content");
    expect(metaRo.description).toBe(contentRo.pageSubtitle);
  });

  it("does not contain a hardcoded bilingual title slash separator", async () => {
    const mod = await loadHelpLayout("de");
    const meta = await mod.generateMetadata();
    expect(meta.title).not.toContain("Hilfe / Help");
  });
});

describe("/help route consolidation", () => {
  it("no longer has a /help/de subroute", () => {
    expect(
      existsSync(join(process.cwd(), "src/app/help/de"))
    ).toBe(false);
  });

  it("no longer has a /help/en subroute", () => {
    expect(
      existsSync(join(process.cwd(), "src/app/help/en"))
    ).toBe(false);
  });

  it("/help/page.tsx no longer hardcodes a redirect to /help/de", async () => {
    const { readFileSync } = await import("fs");
    const src = readFileSync(
      join(process.cwd(), "src/app/help/page.tsx"),
      "utf-8"
    );
    expect(src).not.toContain('redirect("/help/de")');
    expect(src).not.toContain('redirect("/help/en")');
  });
});
