import { describe, it, expect, vi } from "vitest";
import { normalizeLocale, getEmailTranslations } from "../locale";
import { locales } from "@/i18n/config";
import { getTranslations } from "next-intl/server";

describe("normalizeLocale", () => {
  it("returns default for null/undefined/empty", () => {
    expect(normalizeLocale(null)).toBe("de");
    expect(normalizeLocale(undefined)).toBe("de");
    expect(normalizeLocale("")).toBe("de");
  });

  it("recognizes plain locale codes", () => {
    expect(normalizeLocale("de")).toBe("de");
    expect(normalizeLocale("en")).toBe("en");
  });

  it("recognizes every configured locale (full chess-results.com set)", () => {
    for (const locale of locales) {
      expect(normalizeLocale(locale)).toBe(locale);
    }
  });

  it("strips region tags", () => {
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale("de-AT")).toBe("de");
    expect(normalizeLocale("fr-FR")).toBe("fr");
    expect(normalizeLocale("ro-RO")).toBe("ro");
    expect(normalizeLocale("zh-CN")).toBe("zh");
    expect(normalizeLocale("pt-BR")).toBe("pt");
  });

  it("uppercase becomes lowercase", () => {
    expect(normalizeLocale("DE")).toBe("de");
    expect(normalizeLocale("EN-GB")).toBe("en");
    expect(normalizeLocale("FR")).toBe("fr");
  });

  it("unsupported locale falls back to default", () => {
    expect(normalizeLocale("es-ES")).toBe("de");
    expect(normalizeLocale("xx")).toBe("de");
  });
});

describe("getEmailTranslations", () => {
  // getEmailTranslations had zero direct tests before this block — every
  // caller (tournament-reminders.ts, etc.) mocks it away rather than
  // exercising the real wiring to next-intl's getTranslations.
  it("calls next-intl's getTranslations with the NORMALIZED locale and the given namespace", async () => {
    await getEmailTranslations("EN-US", "email.reminder");
    expect(vi.mocked(getTranslations)).toHaveBeenCalledWith({
      locale: "en",
      namespace: "email.reminder",
    });
  });

  it("normalizes a null/undefined recipient locale to the default before calling getTranslations", async () => {
    await getEmailTranslations(null, "common");
    expect(vi.mocked(getTranslations)).toHaveBeenCalledWith({
      locale: "de",
      namespace: "common",
    });
  });

  it("returns a translator function scoped to the requested namespace", async () => {
    const t = await getEmailTranslations("fr", "email.reminder");
    expect(t("subjectOneDay")).toBe("email.reminder.subjectOneDay");
  });
});
