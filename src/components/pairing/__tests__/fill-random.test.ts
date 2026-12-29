import { describe, it, expect, vi } from "vitest";
import { fillRoundRandom } from "../fill-random-api";
import { canFillRandom, fillRandomRequest } from "../fill-random-logic";
import { copyTournament } from "@/components/tournament/duplicate-api";
import { duplicateBody, duplicateTarget } from "@/components/tournament/duplicate-logic";

const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("fill-random (test copies, Phase 6)", () => {
  it("POSTs the options to the round's fill-random route", async () => {
    const fetchImpl = vi.fn(async () => ok({ seed: 9, filled: 3, roundNumber: 2, status: "COMPLETED" }));
    const res = await fillRoundRandom("t1", 2, { drawRate: 0.3, seed: 9 }, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith("/api/tournaments/t1/rounds/2/fill-random", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ drawRate: 0.3, seed: 9 }),
    });
    expect(res.ok && res.data.filled).toBe(3);
  });

  it("the button shows only on a test copy, for a paired round, never read-only", () => {
    expect(canFillRandom({ isTestCopy: true, readOnly: false, status: "PAIRED" })).toBe(true);
    expect(canFillRandom({ isTestCopy: true, readOnly: false, status: "IN_PROGRESS" })).toBe(true);
    expect(canFillRandom({ isTestCopy: false, readOnly: false, status: "PAIRED" })).toBe(false);
    expect(canFillRandom({ isTestCopy: true, readOnly: true, status: "PAIRED" })).toBe(false);
    expect(canFillRandom({ isTestCopy: true, readOnly: false, status: "COMPLETED" })).toBe(false);
    expect(canFillRandom({ isTestCopy: true, readOnly: false, status: "PENDING" })).toBe(false);
  });

  it("the form becomes the request body; out-of-range values disable the button", () => {
    expect(fillRandomRequest({ drawPercent: "30", seed: "", overwrite: false })).toEqual({ drawRate: 0.3 });
    expect(fillRandomRequest({ drawPercent: "0", seed: "42", overwrite: true })).toEqual({
      drawRate: 0,
      seed: 42,
      overwrite: true,
    });
    expect(fillRandomRequest({ drawPercent: "101", seed: "", overwrite: false })).toBeNull();
    expect(fillRandomRequest({ drawPercent: "", seed: "", overwrite: false })).toBeNull();
    expect(fillRandomRequest({ drawPercent: "30", seed: "-1", overwrite: false })).toBeNull();
    expect(fillRandomRequest({ drawPercent: "30", seed: "1.5", overwrite: false })).toBeNull();
  });
});

describe("duplicate dialog (Phase 6)", () => {
  it("a plain copy sends no body (the request as before); a test copy sends its options", async () => {
    const fetchImpl = vi.fn(async () => ok({ id: "n1" }, 201));
    await copyTournament("t1", duplicateBody("copy", true), fetchImpl);
    expect(fetchImpl).toHaveBeenLastCalledWith("/api/tournaments/t1/copy", { method: "POST" });
    await copyTournament("t1", duplicateBody("test", true), fetchImpl);
    expect(fetchImpl).toHaveBeenLastCalledWith("/api/tournaments/t1/copy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ test: true, withRounds: true }),
    });
  });

  it("lands a plain copy in its settings and a test copy on its pairings", () => {
    expect(duplicateTarget("copy", "n1")).toBe("/tournaments/n1/edit");
    expect(duplicateTarget("test", "n1")).toBe("/tournaments/n1/pairings");
  });
});
