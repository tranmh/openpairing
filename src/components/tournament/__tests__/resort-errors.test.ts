import { describe, test, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
// Component entries expand to their extracted siblings (src/test/read-component-sources.ts).
import { readComponentSources } from "@/test/read-component-sources";
import { createResortActions } from "../resort-actions";
import { postTeamSort } from "../team-sort-request";

/**
 * N5: the inline re-sort from the pre-R1 notice (players page) and the team
 * list sort (teams page) must not fail silently — a non-OK response surfaces
 * the server's message as a toast; on the players page a FIDE lock goes
 * through the same break-glass path as the buttons.
 */
const failing = (status: number, body: unknown) =>
  vi.fn(async () => ({ ok: false, status, json: async () => body }) as Response) as unknown as typeof fetch;

describe("players page — resort errors", () => {
  test("a non-OK resort reports the server message", async () => {
    const onError = vi.fn();
    const actions = createResortActions({
      tournamentId: "t1",
      fetch: failing(400, { error: "slugConfirmationRequired" }),
      onPlayers: vi.fn(),
      onSuccess: vi.fn(),
      onError,
      onFideLocked: vi.fn(),
    });
    expect((await actions.post({})).kind).toBe("error");
    expect(onError).toHaveBeenCalledWith("slugConfirmationRequired");
  });

  test("the notice's inline re-sort (handleResortPreRounds) uses the shared actions", () => {
    const src = readComponentSources("src/components/tournament/player-table.tsx");
    const start = src.indexOf("async function handleResortPreRounds");
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf("\n  }\n", start));
    expect(body).toContain("resortActions.post(");
    expect(body).not.toContain("fetch(");
  });
});

describe("teams page — team sort errors", () => {
  test("postTeamSort returns the server message on failure", async () => {
    const result = await postTeamSort({
      tournamentId: "t1",
      mode: "rating_avg",
      fetch: failing(403, { error: "requiresFullAccess" }),
    });
    expect(result).toEqual({ ok: false, error: "requiresFullAccess" });
  });

  test("postTeamSort returns the explained block of a 409", async () => {
    const block = {
      code: "RESORT_SCHEDULE_BOUND",
      reason: "bound",
      consequence: null,
      overridable: false,
      ack: null,
      workarounds: [],
    };
    const result = await postTeamSort({
      tournamentId: "t1",
      mode: "rating_avg",
      fetch: failing(409, { error: "x", code: "REGENERATE_BLOCKED_SCHEDULE_BOUND", block }),
    });
    expect(result).toEqual({ ok: false, error: "x", block });
  });

  test("team-table opens the blocked dialog for a block instead of a toast", () => {
    const src = readFileSync(resolve(process.cwd(), "src/components/tournament/team-table.tsx"), "utf8");
    const start = src.indexOf("async function sortTeams");
    const body = src.slice(start, src.indexOf("\n  }\n", start));
    expect(body).toMatch(/result\.block/);
    expect(body).toContain("blocked.present(");
  });

  test("postTeamSort posts the mode", async () => {
    const fetchFn = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as Response);
    const result = await postTeamSort({
      tournamentId: "t1",
      mode: "alphabetical",
      fetch: fetchFn as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: true });
    expect(fetchFn).toHaveBeenCalledWith(
      "/api/tournaments/t1/teams/sort",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ mode: "alphabetical" }) }),
    );
  });

  test("team-table toasts a failed sort", () => {
    const src = readFileSync(resolve(process.cwd(), "src/components/tournament/team-table.tsx"), "utf8");
    const start = src.indexOf("async function sortTeams");
    const body = src.slice(start, src.indexOf("\n  }\n", start));
    expect(body).toContain("postTeamSort(");
    expect(body).toMatch(/toast\.error\(/);
  });
});
