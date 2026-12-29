/**
 * PUT /api/events/[id]: a league season linked by a rollover (a season
 * before or after it) cannot be switched back to STANDARD (team leagues,
 * review finding 12); an unlinked season can.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/auth-helpers", () => ({ requireEventAccess: vi.fn() }));
vi.mock("@/lib/db", () => {
  const db = {
    event: { findUnique: vi.fn(), update: vi.fn() },
    squadEntry: { count: vi.fn(async () => 0) },
    teamOfficial: { count: vi.fn(async () => 0) },
    teamPairing: { count: vi.fn(async () => 0) },
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  return { db };
});

import { requireEventAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { PUT } from "../route";

const put = (body: unknown) =>
  PUT(
    new Request("http://localhost/api/events/e1", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "e1" }) },
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn(db)) as never);
  vi.mocked(requireEventAccess).mockResolvedValue({ session: { user: { id: "u1", role: "ARBITER" } }, event: { id: "e1", createdById: "u1" }, permission: "OWNER" } as never);
  vi.mocked(db.event.update).mockImplementation((async ({ data }: { data: object }) => ({ id: "e1", ...data })) as never);
});

function stored(links: { previousSeasonId: string | null; nextSeason: { id: string } | null }) {
  vi.mocked(db.event.findUnique).mockImplementation((async (args: { where: { id?: string; publicSlug?: string }; select?: Record<string, unknown> }) => {
    if (args.where.publicSlug) return null;
    if (args.select && "kind" in args.select) return { kind: "LEAGUE_SEASON", ...links };
    return { publicSlug: "liga-2026" };
  }) as never);
}

describe("PUT /api/events/[id] — the kind of a linked season", () => {
  it("a season with a next season: STANDARD is refused (409), nothing written", async () => {
    stored({ previousSeasonId: null, nextSeason: { id: "e2" } });
    const res = await put({ name: "Liga", kind: "STANDARD", publicSlug: "liga-2026" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "seasonKindLocked", details: { field: "kind" } });
    expect(db.event.update).not.toHaveBeenCalled();
  });

  it("a season rolled over from another: refused as well", async () => {
    stored({ previousSeasonId: "e0", nextSeason: null });
    expect((await put({ name: "Liga", kind: "STANDARD", publicSlug: "liga-2026" })).status).toBe(409);
  });

  it("an unlinked season may become STANDARD; other edits of a linked season pass", async () => {
    stored({ previousSeasonId: null, nextSeason: null });
    expect((await put({ name: "Liga", kind: "STANDARD", publicSlug: "liga-2026" })).status).toBe(200);
    stored({ previousSeasonId: "e0", nextSeason: null });
    expect((await put({ name: "Liga neu", kind: "LEAGUE_SEASON", publicSlug: "liga-2026" })).status).toBe(200);
  });

  it("final review: an unlinked season holding league data (squads, officials, reports) stays a season", async () => {
    stored({ previousSeasonId: null, nextSeason: null });
    vi.mocked(db.squadEntry.count).mockResolvedValueOnce(3 as never);
    vi.mocked(db.teamPairing.count).mockResolvedValueOnce(1 as never);
    const res = await put({ name: "Liga", kind: "STANDARD", publicSlug: "liga-2026" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "seasonKindHasLeagueData", details: { field: "kind", squads: 3, officials: 0, reports: 1 } });
    expect(db.event.update).not.toHaveBeenCalled();
  });
});
