/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { redactForPublic } from "@/lib/audit/redact";

/**
 * R4(b): the "continue anyway over an unsorted starting order" record is an
 * arbiter-facing deviation note. The public audit feed keeps the
 * ROUND_GENERATED row but must not expose the override (criterion, FIDE flag,
 * violations incl. team ids / names).
 */
describe("redactForPublic — starting-order override", () => {
  const ev = {
    id: "e1",
    tournamentId: "t1",
    type: "ROUND_GENERATED" as const,
    severity: "NOTICE" as const,
    actorKind: "USER" as const,
    actorUserId: "u1",
    actorLabel: null,
    actor: null,
    entityType: "round",
    entityId: "1",
    payload: {
      meta: {
        roundNumber: 1,
        mode: "swiss-team",
        startingOrderOverride: {
          criterion: "NATIONAL_RATING",
          fideRelevant: true,
          violations: { teamOrder: true, boardOrder: [{ teamId: "tm1", teamName: "Secret Team" }] },
        },
      },
    },
    createdAt: new Date("2026-11-28T10:00:00Z"),
  };

  test("drops the override from meta, keeps the rest", () => {
    const out = redactForPublic(ev);
    expect(out.payload.meta).toEqual({ roundNumber: 1, mode: "swiss-team" });
    const json = JSON.stringify(out);
    for (const leaked of ["startingOrderOverride", "fideRelevant", "violations", "tm1", "Secret Team", "criterion"]) {
      expect(json).not.toContain(leaked);
    }
  });

  test("events without the override are unchanged", () => {
    const plain = { ...ev, payload: { meta: { roundNumber: 2, mode: "swiss" } } };
    expect(redactForPublic(plain).payload.meta).toEqual({ roundNumber: 2, mode: "swiss" });
  });
});
