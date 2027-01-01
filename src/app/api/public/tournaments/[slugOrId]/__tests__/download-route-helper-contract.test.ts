/**
 * Public tournament downloads, kiosk snapshots and broadcast feeds (sweep
 * batches B6c/B6d) — route-helper contract
 * (docs/plans/api-route-helpers-sweep-guide.md).
 *
 * These anonymous GETs resolve the tournament with `resolvePublicTournament()`,
 * which calls Next's `notFound()` for an unknown/unpublished/draft slug. The
 * wrapped handler must let that error propagate unchanged so Next answers its
 * empty-body 404 (never an alerting 500). Any other unexpected failure used to
 * fall through to Next's default 500 (no alert); it now answers the JSON
 * `{ error: common.internalServerError }` through the admin-alerting
 * errorResponse. Success responses (headers, 304s, raw PGN/JSON bodies) are
 * unchanged.
 *
 * The `ical` route has its own contract test (ical-route-helper-contract.test.ts).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { notFound } from "next/navigation";

vi.mock("@/lib/score-sheets/store", () => ({ loadPublishedGames: async () => [], hasPublishedGames: async () => false }));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const m = vi.hoisted(() => ({
  resolve: vi.fn(),
  getBroadcastSnapshot: vi.fn(),
  getCrosstableSnapshot: vi.fn(),
  getKoBracketSnapshot: vi.fn(),
  getLatestResultsSnapshot: vi.fn(),
  getMatchDaySnapshot: vi.fn(),
  getPairingsSnapshot: vi.fn(),
  getStandingsSnapshot: vi.fn(),
  db: {
    tournament: { findUniqueOrThrow: vi.fn() },
    broadcastGame: { findMany: vi.fn() },
    // hasKnockoutBracket (bracket.json): no knockout stage.
    stage: { count: vi.fn(async () => 0) },
  },
}));

vi.mock("@/lib/db", () => ({ db: m.db }));
vi.mock("@/lib/public/resolve-tournament", () => ({
  resolvePublicTournament: (...a: unknown[]) => m.resolve(...a),
}));
vi.mock("@/lib/broadcast/snapshots", () => ({
  getBroadcastSnapshot: (...a: unknown[]) => m.getBroadcastSnapshot(...a),
}));
vi.mock("@/lib/kiosk/snapshots", () => ({
  getCrosstableSnapshot: (...a: unknown[]) => m.getCrosstableSnapshot(...a),
  getKoBracketSnapshot: (...a: unknown[]) => m.getKoBracketSnapshot(...a),
  getLatestResultsSnapshot: (...a: unknown[]) => m.getLatestResultsSnapshot(...a),
  getMatchDaySnapshot: (...a: unknown[]) => m.getMatchDaySnapshot(...a),
  getPairingsSnapshot: (...a: unknown[]) => m.getPairingsSnapshot(...a),
  getStandingsSnapshot: (...a: unknown[]) => m.getStandingsSnapshot(...a),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";

type Handler = (request: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

const BASE = "/api/public/tournaments/[slugOrId]";

/** Route files relative to `[slugOrId]/`, with their static admin-alert label. */
const ROUTES: { path: string; label: string; params?: Record<string, string> }[] = [
  { path: "bracket.json", label: `GET ${BASE}/bracket.json` },
  { path: "broadcast/snapshot", label: `GET ${BASE}/broadcast/snapshot` },
  { path: "crosstable.json", label: `GET ${BASE}/crosstable.json` },
  { path: "games.pgn", label: `GET ${BASE}/games.pgn` },
  { path: "info.json", label: `GET ${BASE}/info.json` },
  { path: "pairings.json", label: `GET ${BASE}/pairings.json` },
  { path: "players.json", label: `GET ${BASE}/players.json` },
  {
    path: "players/[playerId]/player.json",
    label: `GET ${BASE}/players/[playerId]/player.json`,
    params: { playerId: "p1" },
  },
  { path: "schedule.json", label: `GET ${BASE}/schedule.json` },
  { path: "snapshot/crosstable", label: `GET ${BASE}/snapshot/crosstable` },
  { path: "snapshot/games", label: `GET ${BASE}/snapshot/games` },
  { path: "snapshot/ko-bracket", label: `GET ${BASE}/snapshot/ko-bracket` },
  { path: "snapshot/latest", label: `GET ${BASE}/snapshot/latest` },
  { path: "snapshot/matchday", label: `GET ${BASE}/snapshot/matchday` },
  { path: "snapshot/pairings", label: `GET ${BASE}/snapshot/pairings` },
  { path: "snapshot/standings", label: `GET ${BASE}/snapshot/standings` },
  { path: "snapshot/team-standings", label: `GET ${BASE}/snapshot/team-standings` },
  { path: "standings.json", label: `GET ${BASE}/standings.json` },
  { path: "tournament.json", label: `GET ${BASE}/tournament.json` },
];

async function load(path: string): Promise<Handler> {
  const mod = (await import(`../${path}/route`)) as { GET: Handler };
  return mod.GET;
}

const ctx = (extra: Record<string, string> = {}) => ({
  params: Promise.resolve({ slugOrId: "spring-open", ...extra }),
});

function realNotFoundError(): unknown {
  try {
    notFound();
  } catch (err) {
    return err;
  }
}

function tournament(overrides: Record<string, unknown> = {}) {
  return { id: "t1", publicSlug: "spring-open", name: "Spring Open", type: "SWISS", rounds: 5, ...overrides };
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("unknown / unpublished slug → resolver's notFound() propagates to Next (empty-body 404)", () => {
  it.each(ROUTES)("$path", async ({ path, params }) => {
    const nf = realNotFoundError();
    m.resolve.mockImplementation(async () => {
      throw nf;
    });
    const GET = await load(path);
    await expect(GET(new Request(`http://localhost${BASE}/${path}`), ctx(params))).rejects.toBe(nf);
    expect(notifyAdmin).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe("unexpected failure → alerting JSON 500 (was Next's default 500, no alert)", () => {
  it.each(ROUTES)("$path", async ({ path, label, params }) => {
    m.resolve.mockRejectedValue(new Error("db down"));
    const GET = await load(path);
    const res = await GET(new Request(`http://localhost${BASE}/${path}`), ctx(params));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: label, status: 500 },
    });
  });
});

describe("success responses are unchanged", () => {
  beforeEach(() => {
    m.resolve.mockResolvedValue(tournament());
  });

  it.each([
    ["snapshot/crosstable", m.getCrosstableSnapshot],
    ["snapshot/games", m.getBroadcastSnapshot],
    ["snapshot/ko-bracket", m.getKoBracketSnapshot],
    ["snapshot/latest", m.getLatestResultsSnapshot],
    ["snapshot/matchday", m.getMatchDaySnapshot],
    ["snapshot/pairings", m.getPairingsSnapshot],
    ["snapshot/standings", m.getStandingsSnapshot],
    ["snapshot/team-standings", m.getStandingsSnapshot],
  ] as const)("%s → 200 JSON snapshot with Cache-Control: no-store", async (path, builder) => {
    builder.mockResolvedValue({ marker: path });
    const GET = await load(path);
    const res = await GET(new Request(`http://localhost${BASE}/${path}`), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ marker: path });
  });

  it("snapshot query params are passed through as before", async () => {
    m.getLatestResultsSnapshot.mockResolvedValue({});
    m.getPairingsSnapshot.mockResolvedValue({});
    m.getStandingsSnapshot.mockResolvedValue({});
    await (await load("snapshot/latest"))(new Request("http://localhost/x?limit=5"), ctx());
    await (await load("snapshot/latest"))(new Request("http://localhost/x?limit=0"), ctx());
    await (await load("snapshot/pairings"))(new Request("http://localhost/x?round=3"), ctx());
    await (await load("snapshot/standings"))(new Request("http://localhost/x?round=2&category=c1"), ctx());
    await (await load("snapshot/team-standings"))(new Request("http://localhost/x?round=x"), ctx());
    expect(m.getLatestResultsSnapshot.mock.calls).toEqual([["t1", 5], ["t1", 20]]);
    expect(m.getPairingsSnapshot).toHaveBeenCalledWith("t1", 3);
    expect(m.getStandingsSnapshot.mock.calls).toEqual([["t1", 2, "c1"], ["t1", undefined]]);
  });

  it("snapshot/matchday: ?round= passed through, anything else ignored (team leagues, Phase 6 item 8)", async () => {
    m.getMatchDaySnapshot.mockResolvedValue({});
    await (await load("snapshot/matchday"))(new Request("http://localhost/x?round=4"), ctx());
    await (await load("snapshot/matchday"))(new Request("http://localhost/x?round=0"), ctx());
    await (await load("snapshot/matchday"))(new Request("http://localhost/x"), ctx());
    expect(m.getMatchDaySnapshot.mock.calls).toEqual([["t1", 4], ["t1", undefined], ["t1", undefined]]);
  });

  it("broadcast/snapshot: matching ?rev → empty 304 no-store; otherwise the snapshot", async () => {
    m.db.tournament.findUniqueOrThrow.mockResolvedValue({ broadcastRevision: 7 });
    m.getBroadcastSnapshot.mockResolvedValue({ revision: 8, games: [] });
    const GET = await load("broadcast/snapshot");

    const same = await GET(new Request("http://localhost/x?rev=7"), ctx());
    expect(same.status).toBe(304);
    expect(same.headers.get("Cache-Control")).toBe("no-store");
    expect(m.getBroadcastSnapshot).not.toHaveBeenCalled();

    const stale = await GET(new Request("http://localhost/x?rev=6"), ctx());
    expect(stale.status).toBe(200);
    expect(stale.headers.get("Cache-Control")).toBe("no-store");
    expect(await stale.json()).toEqual({ revision: 8, games: [] });
  });

  it("games.pgn: raw PGN body with its download headers", async () => {
    m.db.broadcastGame.findMany.mockResolvedValue([{ pgn: "[Event \"A\"]\n\n1. e4 *\n\n" }, { pgn: "[Event \"B\"]\n\n1. d4 *" }]);
    const GET = await load("games.pgn");
    const res = await GET(new Request("http://localhost/x?round=2"), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/x-chess-pgn; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="spring-open-round-2.pgn"');
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.text()).toBe("[Event \"A\"]\n\n1. e4 *\n\n[Event \"B\"]\n\n1. d4 *\n");
  });

  it("bracket.json for a non-knockout tournament keeps its JSON 404 (no alert)", async () => {
    const GET = await load("bracket.json");
    const res = await GET(new Request("http://localhost/x"), ctx());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "common.notFound" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});
