/**
 * The portal compares the cookie's address with Player.email
 * case-insensitively (RISK-031): the cookie holds the lower-cased address,
 * Player.email the address as typed at registration ("Anna@X.com"). The
 * routes with their own suites (portal GET, results, confirm, dispute,
 * check-in, QR, byes, withdraw, images, report.pdf) pin it there; this file
 * covers accepting the rules and dismissing a highlight.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

const { mockResolve, calls, answers } = vi.hoisted(() => ({
  mockResolve: vi.fn(),
  calls: [] as Array<{ model: string; op: string; args: Record<string, unknown> }>,
  answers: new Map<string, unknown>(),
}));
vi.mock("@/lib/public/resolve-public-tournament", () => ({ resolvePublicTournamentForApi: mockResolve }));
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: vi.fn(async () => "anna@x.com"),
  getPortalPlayerId: vi.fn(async () => null),
}));
// A recording database: each call is logged and answered from `answers`.
vi.mock("@/lib/db", () => ({
  db: new Proxy(
    {},
    {
      get: (_t, model: string) =>
        new Proxy(
          {},
          {
            get: (_m, op: string) => async (args: Record<string, unknown>) => {
              calls.push({ model, op, args });
              return answers.get(`${model}.${op}`) ?? null;
            },
          },
        ),
    },
  ),
}));

import { POST as acceptRules } from "../accept-rules/route";
import { PATCH as dismissHighlight } from "../highlights/[highlightId]/route";

type Res = { status: number; body: Record<string, unknown> };

beforeEach(() => {
  calls.length = 0;
  answers.clear();
  mockResolve.mockResolvedValue({ id: "t1", status: "IN_PROGRESS", rulesVersion: "v1" });
});

describe("portal email compared case-insensitively", () => {
  it("accept-rules looks the player up by the cookie address, case-insensitively", async () => {
    answers.set("player.findFirst", { id: "p1", email: "Anna@X.com" });
    const res = (await acceptRules(
      { json: async () => ({ playerId: "p1", rulesVersion: "v1" }) } as unknown as Request,
      { params: Promise.resolve({ slugOrId: "cup" }) },
    )) as unknown as Res;
    expect(calls[0]).toMatchObject({
      model: "player",
      op: "findFirst",
      args: { where: { id: "p1", tournamentId: "t1", email: { equals: "anna@x.com", mode: "insensitive" } } },
    });
    expect(res.status).toBe(200);
  });

  it("a highlight of a player stored as \"Anna@X.com\" is dismissed by its owner", async () => {
    answers.set("highlight.findUnique", { id: "h1", player: { id: "p1", email: "Anna@X.com", tournamentId: "t1" } });
    const res = (await dismissHighlight({} as Request, {
      params: Promise.resolve({ slugOrId: "cup", highlightId: "h1" }),
    })) as unknown as Res;
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(calls.map((c) => `${c.model}.${c.op}`)).toContain("highlight.update");
  });
});
