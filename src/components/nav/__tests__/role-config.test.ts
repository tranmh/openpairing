import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { roleLabelKey, roleVariant } from "../role-config";
import { locales } from "@/i18n/config";

// navbar-integration.test.ts only spot-checks ADMIN/ARBITER/PLAYER exist in
// EN + DE. This file closes the rest of the gap:
//   - SUPER_ADMIN and VIEWER (used by mobile-nav's badge fallback and
//     user-menu) were never checked at all;
//   - none of the 5 roles were checked across the other 29 locale bundles
//     (key-parity is enforced by i18n/__tests__/translations.test.ts, but
//     that only proves en.json and the locale agree with each other, not
//     that role-config.ts's own keys are among them);
//   - roleVariant (the Badge color per role) had zero coverage at all —
//     a mutant flattening every role to the same variant would pass every
//     existing test.

const MESSAGES_DIR = join(__dirname, "..", "..", "..", "..", "messages");
function loadNav(locale: string): Record<string, string> {
  const bundle = JSON.parse(readFileSync(join(MESSAGES_DIR, `${locale}.json`), "utf-8"));
  return bundle.nav;
}

const ROLES = ["ADMIN", "ARBITER", "PLAYER", "SUPER_ADMIN", "VIEWER"] as const;

describe("role-config", () => {
  describe("roleLabelKey", () => {
    it("covers exactly the five roles used across the app", () => {
      expect(Object.keys(roleLabelKey).sort()).toEqual([...ROLES].sort());
    });

    it("maps each role to its own distinct label key", () => {
      expect(roleLabelKey.ADMIN).toBe("roleAdmin");
      expect(roleLabelKey.ARBITER).toBe("roleArbiter");
      expect(roleLabelKey.PLAYER).toBe("rolePlayer");
      expect(roleLabelKey.SUPER_ADMIN).toBe("roleSuperAdmin");
      expect(roleLabelKey.VIEWER).toBe("roleViewer");
    });

    it("no two roles share a label key", () => {
      const keys = Object.values(roleLabelKey);
      expect(new Set(keys).size).toBe(keys.length);
    });

    for (const locale of locales) {
      it(`every roleLabelKey value exists in ${locale}.json's nav namespace`, () => {
        const nav = loadNav(locale);
        for (const role of ROLES) {
          expect(nav, `${locale} nav.${roleLabelKey[role]}`).toHaveProperty(roleLabelKey[role]);
          expect(nav[roleLabelKey[role]], `${locale} nav.${roleLabelKey[role]} non-empty`).toBeTruthy();
        }
      });
    }
  });

  describe("roleVariant", () => {
    it("covers exactly the five roles used across the app", () => {
      expect(Object.keys(roleVariant).sort()).toEqual([...ROLES].sort());
    });

    it("only uses variants the Badge component actually supports", () => {
      const allowed = new Set(["default", "secondary", "outline"]);
      for (const role of ROLES) {
        expect(allowed.has(roleVariant[role]), `${role} -> ${roleVariant[role]}`).toBe(true);
      }
    });

    it("pins the specific variant chosen per role (regression guard against a flattened mapping)", () => {
      expect(roleVariant.ADMIN).toBe("default");
      expect(roleVariant.ARBITER).toBe("secondary");
      expect(roleVariant.PLAYER).toBe("outline");
      expect(roleVariant.SUPER_ADMIN).toBe("default");
      expect(roleVariant.VIEWER).toBe("outline");
    });
  });

  describe("consumers fall back to roleViewer for an unrecognized role", () => {
    // mobile-nav.tsx and user-menu.tsx both do `roleLabelKey[userRole] ?? "roleViewer"`
    // / `roleVariant[userRole] ?? "outline"` — verify the fallback key/variant
    // they hardcode actually correspond to a real role, so the fallback
    // itself doesn't silently produce a missing translation.
    it("roleViewer is a valid, real key (the mobile-nav/user-menu fallback target)", () => {
      expect(roleLabelKey.VIEWER).toBe("roleViewer");
    });
  });
});
