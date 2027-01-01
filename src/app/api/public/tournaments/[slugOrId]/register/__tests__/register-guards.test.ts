/**
 * Guard matrix + success contract for POST /register. The sibling
 * duplicate-guard.test.ts owns the in-transaction duplicate identity logic;
 * this suite owns everything around it: the gate ladder in order
 * (resolve → registrationOpen → invite → deadline → portal cookie →
 * body parse → rules gate → privacy gate), the portal-email binding of the
 * created rows, and the best-effort returning-hints contract.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockRegistrationCreate = vi.fn();
const mockTransaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    registration: {
      create: (...args: unknown[]) => mockRegistrationCreate(...args),
      findMany: vi.fn(async () => []),
    },
    player: { findMany: vi.fn(async () => []) },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      mockTransaction(fn),
  },
}));

const mockResolve = vi.fn();
// Signed out; no limits here (src/lib/registration/__tests__/self-registration.pglite.test.ts has both).
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/address-limit", () => ({ addressMayTry: async () => true, mailboxMayTry: async () => true }));
vi.mock("@/lib/rounds/lock", () => ({ lockTournamentRow: async () => null }));
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...args: unknown[]) => mockResolve(...args),
}));

const mockGetPortalEmail = vi.fn();
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: (...args: unknown[]) => mockGetPortalEmail(...args),
}));

const mockCheckInviteAccess = vi.fn();
vi.mock("@/lib/invite-token", () => ({
  checkInviteAccess: (...args: unknown[]) => mockCheckInviteAccess(...args),
}));

const mockSendEmail = vi.fn();
vi.mock("@/lib/email", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/email-templates", () => ({
  registrationReceivedEmail: vi.fn(async () => "<html/>"),
}));

vi.mock("@/lib/email/locale", () => ({
  normalizeLocale: vi.fn((l: unknown) => l ?? "de"),
}));

vi.mock("@/lib/landing/ical", () => ({
  buildSingleEvent: vi.fn(() => ({ value: "BEGIN:VCALENDAR" })),
}));

vi.mock("@/lib/landing/base-url", () => ({
  getBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

const mockRecognize = vi.fn();
vi.mock("@/lib/profile/load-profile-data", () => ({
  recognizeReturningPlayer: (...args: unknown[]) => mockRecognize(...args),
}));

const mockFindOrCreatePlayerUser = vi.fn();
vi.mock("@/lib/profile/user-resolver", () => ({
  findOrCreatePlayerUser: (...args: unknown[]) =>
    mockFindOrCreatePlayerUser(...args),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function makeTx() {
  let seq = 0;
  return {
    // No further stage has begun.
    tournamentFollowUp: { count: async () => 0 },
    registration: {
      count: async () => 0,
      aggregate: async () => ({ _max: { waitlistPosition: null } }),
      create: vi.fn(async (args: { data: unknown }) => ({
        id: `reg-${++seq}`,
        status: "PENDING",
        ...(args.data as object),
      })),
      findMany: vi.fn(async (): Promise<unknown[]> => []),
    },
    player: { findMany: vi.fn(async (): Promise<unknown[]> => []) },
    tournament: { findUnique: async () => mockResolve() },
  };
}

let tx: ReturnType<typeof makeTx>;

function tournamentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "tournament-A",
    name: "Open A",
    publicSlug: "open-a",
    status: "SETUP",
    registrationOpen: true,
    registrationDeadline: null,
    rulesVersion: null,
    privacyVersion: "v1",
    dateFrom: null,
    dateTo: null,
    location: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  tx = makeTx();
  mockTransaction.mockImplementation(async (fn) => fn(tx));
  mockResolve.mockResolvedValue(tournamentRow());
  mockGetPortalEmail.mockResolvedValue("parent@example.com");
  mockCheckInviteAccess.mockReturnValue({ allowed: true });
  mockRecognize.mockResolvedValue(null);
  mockFindOrCreatePlayerUser.mockResolvedValue({
    id: "user-1",
    email: "parent@example.com",
    role: "PLAYER",
  });
});

function fakeRequest(body: object, query = ""): Request {
  return {
    json: async () => body,
    url: `http://localhost:3000/api/public/tournaments/open-a/register${query}`,
  } as unknown as Request;
}

async function callRoute(body: object, query = "") {
  const { POST } = await import("../route");
  return (await POST(fakeRequest(body, query), {
    params: Promise.resolve({ slugOrId: "open-a" }),
  })) as unknown as {
    status: number;
    body: {
      error?: string;
      email?: string;
      returning?: unknown;
      registrations?: unknown[];
    };
  };
}

const validPlayer = {
  name: "John Doe",
  birthDate: "1990-05-01",
  acceptedPrivacyVersion: "v1",
};

describe("POST /register — gate ladder", () => {
  it("404s for an unknown tournament before the portal cookie is even read", async () => {
    mockResolve.mockResolvedValue(null);

    const res = await callRoute(validPlayer);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("tournamentNotFound");
    expect(mockGetPortalEmail).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("403s registrationNotOpen when registration is closed", async () => {
    mockResolve.mockResolvedValue(tournamentRow({ registrationOpen: false }));

    const res = await callRoute(validPlayer);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("registrationNotOpen");
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("403s with the invite gate's reason and forwards the ?invite= param", async () => {
    mockCheckInviteAccess.mockReturnValue({
      allowed: false,
      reason: "Invalid or missing invite token",
    });

    const res = await callRoute(validPlayer, "?invite=tok-123");

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Invalid or missing invite token");
    expect(mockCheckInviteAccess).toHaveBeenCalledWith(
      expect.objectContaining({ id: "tournament-A" }),
      "tok-123",
    );
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("403s registrationDeadlinePassed when the deadline is in the past", async () => {
    mockResolve.mockResolvedValue(
      tournamentRow({ registrationDeadline: new Date(Date.now() - 60_000) }),
    );

    const res = await callRoute(validPlayer);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("registrationDeadlinePassed");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("still accepts registrations while the deadline lies in the future", async () => {
    mockResolve.mockResolvedValue(
      tournamentRow({ registrationDeadline: new Date(Date.now() + 60_000) }),
    );

    const res = await callRoute(validPlayer);

    expect(res.status).toBe(201);
  });

  it("400s registrationEmailRequired without an account, a portal cookie and an address — no User row is auto-created", async () => {
    mockGetPortalEmail.mockResolvedValue(null);

    const res = await callRoute(validPlayer);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("registrationEmailRequired");
    expect(mockFindOrCreatePlayerUser).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("400s rulesMustBeAccepted when the tournament pins a rulesVersion the body does not accept", async () => {
    mockResolve.mockResolvedValue(tournamentRow({ rulesVersion: "r2" }));

    const res = await callRoute(validPlayer); // no acceptedRulesVersion

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("rulesMustBeAccepted");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("400s rulesMustBeAccepted for a STALE rules version too", async () => {
    mockResolve.mockResolvedValue(tournamentRow({ rulesVersion: "r2" }));

    const res = await callRoute({ ...validPlayer, acceptedRulesVersion: "r1" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("rulesMustBeAccepted");
  });

  it("bulk: rules gate reads consents.acceptedRulesVersion", async () => {
    mockResolve.mockResolvedValue(tournamentRow({ rulesVersion: "r2" }));

    const res = await callRoute({
      registrant: { registrantRelationship: "PARENT" },
      consents: { acceptedPrivacyVersion: "v1" }, // rules missing
      players: [{ name: "Kid One" }],
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("rulesMustBeAccepted");
  });

  it("400s privacyMustBeAccepted when the privacy version does not match", async () => {
    const res = await callRoute({
      ...validPlayer,
      acceptedPrivacyVersion: "v0",
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("privacyMustBeAccepted");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("400s invalidRegistrationData for schema garbage (missing name)", async () => {
    const res = await callRoute({ birthDate: "1990-05-01" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidRegistrationData");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("400s invalidRegistrationData for an unparseable birthDate (approval-crash guard)", async () => {
    const res = await callRoute({ ...validPlayer, birthDate: "not-a-date" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidRegistrationData");
  });
});

describe("POST /register — success contract", () => {
  it("binds the Registration row to the PORTAL email, never a body-supplied one", async () => {
    const res = await callRoute({
      ...validPlayer,
      email: "attacker@evil.example", // not a schema field; must be ignored
    } as object);

    expect(res.status).toBe(201);
    const createArgs = tx.registration.create.mock.calls[0][0] as {
      data: { email: string; tournamentId: string };
    };
    expect(createArgs.data.email).toBe("parent@example.com");
    expect(createArgs.data.tournamentId).toBe("tournament-A");
  });

  it("sends exactly one confirmation email to the portal email with the .ics attachment", async () => {
    await callRoute(validPlayer);

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const arg = mockSendEmail.mock.calls[0][0] as {
      to: string;
      attachments?: Array<{ filename: string; contentType: string }>;
    };
    expect(arg.to).toBe("parent@example.com");
    expect(arg.attachments).toHaveLength(1);
    expect(arg.attachments?.[0].filename).toBe("open-a.ics");
  });

  it("single shape answers the created row + returning hints", async () => {
    mockRecognize.mockResolvedValue({ knownClubs: ["SC Test"] });

    const res = await callRoute(validPlayer);

    expect(res.status).toBe(201);
    expect(res.body.returning).toEqual({ knownClubs: ["SC Test"] });
    expect(res.body.registrations).toBeUndefined();
  });

  it("bulk shape answers { registrations: [...], returning }", async () => {
    const res = await callRoute({
      registrant: { registrantRelationship: "PARENT", registrantName: "P" },
      consents: { acceptedPrivacyVersion: "v1" },
      players: [{ name: "Kid One" }, { name: "Kid Two" }],
    });

    expect(res.status).toBe(201);
    expect(res.body.registrations).toHaveLength(2);
  });

  it("returning-hints failure is best-effort: still 201 with returning null", async () => {
    mockRecognize.mockRejectedValue(new Error("profile service down"));

    const res = await callRoute(validPlayer);

    expect(res.status).toBe(201);
    expect(res.body.returning).toBeNull();
  });

  it("embeds the registrant's User id into playerData for the approval route", async () => {
    await callRoute(validPlayer);

    const createArgs = tx.registration.create.mock.calls[0][0] as {
      data: { playerData: { _userId: string } };
    };
    expect(createArgs.data.playerData._userId).toBe("user-1");
  });
});
