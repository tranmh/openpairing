/// <reference types="vitest/globals" />
import { beforeAll, describe, it, expect, vi } from "vitest";

// The manifest reads the active locale (`getLocale`) and the `manifest`
// translation namespace (`getTranslations`) so the installed PWA is localized.
// Both are request-scoped next-intl/server APIs, so we stub them here. The stub
// mirrors the real `manifest` namespace, where every locale keeps the same
// product name and only `description` differs.
const localeMessages: Record<string, Record<string, string>> = {
  de: {
    name: "OpenPairing",
    shortName: "OpenPairing",
    description: "Schachturnier-Verwaltungssystem",
  },
  fr: {
    name: "OpenPairing",
    shortName: "OpenPairing",
    description: "Système de gestion de tournois d'échecs",
  },
  ro: {
    name: "OpenPairing",
    shortName: "OpenPairing",
    description: "Sistem de gestionare a turneelor de șah",
  },
};

let currentLocale = "de";

vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => currentLocale),
  getTranslations: vi.fn(
    async () => (key: string) => localeMessages[currentLocale]?.[key] ?? key
  ),
}));

import manifest from "../manifest";

describe("manifest", () => {
  let result: Awaited<ReturnType<typeof manifest>>;

  beforeAll(async () => {
    currentLocale = "de";
    result = await manifest();
  });

  describe("PWA installability requirements", () => {
    it("has a name", () => {
      expect(result.name).toBe("OpenPairing");
    });

    it("has a short_name", () => {
      expect(result.short_name).toBe("OpenPairing");
    });

    it("starts at / (an installed app without an account must not land on the login redirect)", () => {
      expect(result.start_url).toBe("/");
    });

    it("has scope / (the whole site, like the service worker)", () => {
      expect(result.scope).toBe("/");
    });

    it("has display mode set to standalone", () => {
      expect(result.display).toBe("standalone");
    });

    it("has theme_color pinned to the dark-mode brand color", () => {
      // Was toBeTruthy()-only; theme_color is a hardcoded literal in
      // manifest.ts (not locale/theme dependent), so pin the exact value —
      // a regression that swapped in an arbitrary/invalid color would
      // otherwise still pass.
      expect(result.theme_color).toBe("#1a1a1a");
    });

    it("has background_color pinned to the logo's cream background (splash screen)", () => {
      expect(result.background_color).toBe("#E9E3D6");
    });
  });

  describe("localization", () => {
    it("sets lang to the active locale", () => {
      expect(result.lang).toBe("de");
    });

    it("pulls the description from the manifest translations namespace", () => {
      expect(result.description).toBe("Schachturnier-Verwaltungssystem");
    });

    it("emits a localized description for a non-default locale", async () => {
      currentLocale = "fr";
      const fr = await manifest();
      expect(fr.lang).toBe("fr");
      expect(fr.description).toBe("Système de gestion de tournois d'échecs");
      currentLocale = "de";
    });

    it("emits a localized manifest for Romanian", async () => {
      currentLocale = "ro";
      const ro = await manifest();
      expect(ro.lang).toBe("ro");
      expect(ro.description).toBe("Sistem de gestionare a turneelor de șah");
      currentLocale = "de";
    });
  });

  describe("text direction (dir)", () => {
    // Zero coverage previously for the isRtlLocale() wiring — a regression
    // here would ship a left-to-right-only installed PWA shell for the one
    // RTL locale this project supports (ar).
    it("sets dir to ltr for a non-RTL locale (de)", async () => {
      currentLocale = "de";
      const de = await manifest();
      expect(de.dir).toBe("ltr");
    });

    it("sets dir to rtl for the configured RTL locale (ar)", async () => {
      currentLocale = "ar";
      const ar = await manifest();
      expect(ar.dir).toBe("rtl");
      currentLocale = "de";
    });
  });

  describe("icons", () => {
    it("includes a 192x192 icon (required for installability)", () => {
      const icon192 = result.icons?.find((i) => i.sizes === "192x192");
      expect(icon192).toBeDefined();
      expect(icon192!.type).toBe("image/png");
    });

    it("includes a 512x512 icon (required for installability)", () => {
      const icon512 = result.icons?.find(
        (i) => i.sizes === "512x512" && (!("purpose" in i) || i.purpose !== "maskable")
      );
      expect(icon512).toBeDefined();
      expect(icon512!.type).toBe("image/png");
    });

    it("includes a maskable icon for adaptive icon support", () => {
      const maskable = result.icons?.find(
        (i) => "purpose" in i && i.purpose === "maskable"
      );
      expect(maskable).toBeDefined();
      expect(maskable!.sizes).toBe("512x512");
    });

    it("has at least 3 icons", () => {
      expect(result.icons?.length).toBeGreaterThanOrEqual(3);
    });

    it("all icon src paths start with /", () => {
      for (const icon of result.icons ?? []) {
        expect(icon.src).toMatch(/^\//);
      }
    });
  });

  describe("short_name length", () => {
    it("is 12 characters or fewer (recommended for home screen)", () => {
      expect(result.short_name!.length).toBeLessThanOrEqual(12);
    });
  });
});
