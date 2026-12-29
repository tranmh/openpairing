import { describe, test, expect, vi } from "vitest";
import { createResortActions } from "../resort-actions";

/**
 * N4: behavioural test of the players-page resort requests (no jsdom — the
 * smallest extractable handler): a 409 FIDE_MODE_LOCKED from the resort route
 * opens the break-glass dialog (onFideLocked with the original body), and
 * confirming re-sends the SAME mode / criterion / slug with breakGlass: true.
 */
function scriptedFetch(responses: Array<{ status: number; body: unknown }>) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
    const r = responses.shift() ?? { status: 200, body: [] };
    return { ok: r.status < 300, status: r.status, json: async () => r.body } as Response;
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

function setup(responses: Array<{ status: number; body: unknown }>) {
  const { fetchFn, calls } = scriptedFetch(responses);
  const handlers = {
    onPlayers: vi.fn(),
    onSuccess: vi.fn(),
    onError: vi.fn(),
    onFideLocked: vi.fn(),
  };
  const actions = createResortActions({ tournamentId: "t1", fetch: fetchFn, ...handlers });
  return { actions, calls, ...handlers };
}

const LOCKED = { status: 409, body: { code: "FIDE_MODE_LOCKED", error: "locked" } };

const SCHEDULE_BOUND_BLOCK = {
  code: "RESORT_SCHEDULE_BOUND",
  reason: "The schedule was drawn from the starting ranks.",
  consequence: null,
  overridable: false,
  ack: null,
  workarounds: [{ id: "openPairings", kind: "link", label: "Open the pairings", href: "/tournaments/t1/pairings" }],
};

describe("createResortActions — explained blocks", () => {
  test("a 409 with a block → onBlocked(block), no error toast", async () => {
    const { fetchFn } = scriptedFetch([
      {
        status: 409,
        body: { code: "REGENERATE_BLOCKED_SCHEDULE_BOUND", error: "bound", block: SCHEDULE_BOUND_BLOCK },
      },
    ]);
    const onBlocked = vi.fn();
    const onError = vi.fn();
    const actions = createResortActions({
      tournamentId: "t1",
      fetch: fetchFn,
      onPlayers: vi.fn(),
      onSuccess: vi.fn(),
      onError,
      onFideLocked: vi.fn(),
      onBlocked,
    });
    const result = await actions.post({ confirmSlug: "s" });
    expect(result.kind).toBe("blocked");
    expect(onBlocked).toHaveBeenCalledWith(SCHEDULE_BOUND_BLOCK);
    expect(onError).not.toHaveBeenCalled();
  });

  test("without an onBlocked handler the block's error is toasted as before", async () => {
    const s = setup([
      {
        status: 409,
        body: { code: "REGENERATE_BLOCKED_SCHEDULE_BOUND", error: "bound", block: SCHEDULE_BOUND_BLOCK },
      },
    ]);
    const result = await s.actions.post({});
    expect(result).toEqual({ kind: "error", error: "bound" });
    expect(s.onError).toHaveBeenCalledWith("bound");
  });
});

describe("createResortActions — FIDE-mode break-glass", () => {
  test("409 FIDE_MODE_LOCKED → onFideLocked(body), no error toast", async () => {
    const s = setup([LOCKED]);
    const result = await s.actions.post({ mode: "RANDOM" });
    expect(result.kind).toBe("fideLocked");
    expect(s.onFideLocked).toHaveBeenCalledWith({ mode: "RANDOM" });
    expect(s.onError).not.toHaveBeenCalled();
  });

  test("confirming re-sends the same body with breakGlass: true", async () => {
    const s = setup([LOCKED, { status: 200, body: [{ id: "p1" }] }]);
    await s.actions.post({ confirmSlug: "my-slug", sortingDisplay: "RATING_MAX" });
    const held = s.onFideLocked.mock.calls[0][0] as Record<string, unknown>;
    const result = await s.actions.confirmBreakGlass(held);
    expect(s.calls.map((c) => c.url)).toEqual([
      "/api/tournaments/t1/players/resort",
      "/api/tournaments/t1/players/resort",
    ]);
    expect(s.calls[1].body).toEqual({
      confirmSlug: "my-slug",
      sortingDisplay: "RATING_MAX",
      breakGlass: true,
    });
    expect(result.kind).toBe("ok");
    expect(s.onPlayers).toHaveBeenCalledWith([{ id: "p1" }]);
  });

  test("a second lock after break-glass is an error, not another dialog", async () => {
    const s = setup([LOCKED]);
    const result = await s.actions.confirmBreakGlass({ mode: "RANDOM" });
    expect(result.kind).toBe("error");
    expect(s.onFideLocked).not.toHaveBeenCalled();
    expect(s.onError).toHaveBeenCalledWith("locked");
  });
});
