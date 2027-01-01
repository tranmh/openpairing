/**
 * A finished tournament's portal (docs/plans/player-journey-bundle.md, C1):
 * an email portal link still logs in after the end — the tournament-completed
 * mail sends players there for their personal reports — but the portal's
 * mutations of the field are closed with an explained 409. Byes and check-in
 * have their own suites; this one covers accepting the rules and the two
 * registrations (individual, team).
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

const { mockResolve, mockGetPortalEmail, writes } = vi.hoisted(() => ({
  mockResolve: vi.fn(),
  mockGetPortalEmail: vi.fn(),
  writes: vi.fn(),
}));
// Signed out; no limits here (src/lib/registration/__tests__/self-registration.pglite.test.ts has both).
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/address-limit", () => ({ addressMayTry: async () => true, mailboxMayTry: async () => true }));
vi.mock("@/lib/rounds/lock", () => ({ lockTournamentRow: async () => null }));
vi.mock("@/lib/public/resolve-public-tournament", () => ({ resolvePublicTournamentForApi: mockResolve }));
vi.mock("@/lib/portal-auth", () => ({ getPortalEmail: mockGetPortalEmail }));
// Every DB call is a write the refusal must prevent.
vi.mock("@/lib/db", () => ({
  db: new Proxy(
    {},
    { get: (_t, model) => new Proxy({}, { get: (_m, op) => (op === "count" && model === "tournamentFollowUp" ? async () => 0 : (...args: unknown[]) => writes(model, op, args)) }) },
  ),
}));
vi.mock("@/lib/profile/user-resolver", () => ({ findOrCreatePlayerUser: (...a: unknown[]) => writes("user", "findOrCreate", a) }));

import { POST as acceptRules } from "../accept-rules/route";
import { POST as register } from "../register/route";
import { POST as registerTeam } from "../register-team/route";

type Res = { status: number; body: Record<string, unknown> };
const params = { params: Promise.resolve({ slugOrId: "cup" }) };
const req = (body: unknown) =>
  ({ url: "http://x/api/public/tournaments/cup/register", json: async () => body }) as unknown as Request;

function finished(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    publicSlug: "cup",
    type: "SWISS",
    status: "COMPLETED",
    registrationOpen: true,
    allowTeamRegistration: true,
    registrationDeadline: null,
    rulesVersion: "v1",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetPortalEmail.mockResolvedValue("anna@x.com");
});

describe("portal mutations of a finished tournament", () => {
  it("accept-rules → 409 tournamentFinishedNoRulesChange, nothing written", async () => {
    mockResolve.mockResolvedValue(finished());
    const res = (await acceptRules(req({ playerId: "p1", rulesVersion: "v1" }), params)) as unknown as Res;
    expect(res).toEqual({ status: 409, body: { error: "tournamentFinishedNoRulesChange" } });
    expect(writes).not.toHaveBeenCalled();
  });

  it("register → 409 tournamentFinishedNoRegistration even with registration left open", async () => {
    mockResolve.mockResolvedValue(finished());
    const res = (await register(req({ name: "Anna" }), params)) as unknown as Res;
    expect(res).toEqual({ status: 409, body: { error: "tournamentFinishedNoRegistration", code: "FINISHED" } });
    expect(writes).not.toHaveBeenCalled();
  });

  it("register-team → 409 tournamentFinishedNoRegistration even with team registration left open", async () => {
    mockResolve.mockResolvedValue(finished({ type: "SWISS_TEAM" }));
    const res = (await registerTeam(req({ teamName: "A" }), params)) as unknown as Res;
    expect(res).toEqual({ status: 409, body: { error: "tournamentFinishedNoRegistration", code: "FINISHED" } });
    expect(writes).not.toHaveBeenCalled();
  });
});
