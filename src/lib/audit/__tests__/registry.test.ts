/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { AuditEventType } from "@/generated/prisma/enums";
import { AUDIT_REGISTRY, getEntry } from "@/lib/audit/registry";

describe("AUDIT_REGISTRY", () => {
  test("has an entry for every AuditEventType (exhaustive)", () => {
    for (const t of Object.values(AuditEventType)) {
      expect(AUDIT_REGISTRY[t]).toBeDefined();
      expect(AUDIT_REGISTRY[t].i18nKey).toMatch(/^auditEvents\./);
      expect(["INFO", "NOTICE", "CRITICAL"]).toContain(AUDIT_REGISTRY[t].severity);
      expect(typeof AUDIT_REGISTRY[t].publicVisible).toBe("boolean");
    }
  });

  test("CRITICAL events include lifecycle, manual pairing, result override, collaborator changes", () => {
    const critical = Object.entries(AUDIT_REGISTRY)
      .filter(([, v]) => v.severity === "CRITICAL")
      .map(([k]) => k);
    expect(critical).toEqual(
      expect.arrayContaining([
        "TOURNAMENT_RESET",
        "TOURNAMENT_RESTORED",
        "ROUND_REGENERATED",
        "PAIRING_EDITED_MANUALLY",
        "RESULT_OVERRIDDEN",
        "COLLABORATOR_ADDED",
        "COLLABORATOR_REMOVED",
        "COLLABORATOR_PERMISSION_CHANGED",
      ]),
    );
  });

  test("system events are INFO and NOT publicVisible", () => {
    const sysTypes = ["SYSTEM_DWZ_SYNC", "SYSTEM_AUTO_BACKUP", "SYSTEM_REMINDER_SENT", "SYSTEM_MAGIC_LINK_ISSUED"] as const;
    for (const t of sysTypes) {
      expect(AUDIT_REGISTRY[t].severity).toBe("INFO");
      expect(AUDIT_REGISTRY[t].publicVisible).toBe(false);
    }
  });

  test("clearly competitive events are publicVisible (so spectators see what happened)", () => {
    const visible = ["ROUND_GENERATED", "RESULT_ENTERED", "PAIRING_EDITED_MANUALLY", "TOURNAMENT_RESTORED"] as const;
    for (const t of visible) {
      expect(AUDIT_REGISTRY[t].publicVisible).toBe(true);
    }
  });

  test("collaborator changes are NEVER publicVisible (sensitive access control)", () => {
    expect(AUDIT_REGISTRY.COLLABORATOR_ADDED.publicVisible).toBe(false);
    expect(AUDIT_REGISTRY.COLLABORATOR_REMOVED.publicVisible).toBe(false);
    expect(AUDIT_REGISTRY.COLLABORATOR_PERMISSION_CHANGED.publicVisible).toBe(false);
  });
});

describe("getEntry", () => {
  test("returns the registry entry for a known type", () => {
    expect(getEntry("RESULT_OVERRIDDEN")).toEqual(AUDIT_REGISTRY.RESULT_OVERRIDDEN);
  });
});
