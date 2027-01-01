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
const mockRegistrationFindMany = vi.fn();
const mockPlayerFindMany = vi.fn();
const mockTransaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    registration: {
      create: (...args: unknown[]) => mockRegistrationCreate(...args),
      findMany: (...args: unknown[]) => mockRegistrationFindMany(...args),
    },
    player: {
      findMany: (...args: unknown[]) => mockPlayerFindMany(...args),
    },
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

vi.mock("@/lib/invite-token", () => ({
  checkInviteAccess: vi.fn(() => ({ allowed: true })),
}));

const mockSendEmail = vi.fn();
vi.mock("@/lib/email", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/email-templates", () => ({
  registrationReceivedEmail: vi.fn(async () => "<html/>"),
}));

vi.mock("@/lib/landing/ical", () => ({
  buildSingleEvent: vi.fn(() => ({ value: undefined })),
}));

vi.mock("@/lib/landing/base-url", () => ({
  getBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

vi.mock("@/lib/profile/load-profile-data", () => ({
  recognizeReturningPlayer: vi.fn(async () => null),
}));

vi.mock("@/lib/profile/user-resolver", () => ({
  findOrCreatePlayerUser: vi.fn(async () => ({
    id: "user-1",
    email: "parent@example.com",
    role: "PLAYER",
  })),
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
      create: vi.fn(async () => ({ id: `reg-${++seq}`, status: "PENDING" })),
      findMany: vi.fn(async (): Promise<unknown[]> => []),
    },
    player: {
      findMany: vi.fn(async (): Promise<unknown[]> => []),
    },
    tournament: { findUnique: async () => mockResolve() },
  };
}

let tx: ReturnType<typeof makeTx>;

beforeEach(() => {
  vi.clearAllMocks();
  tx = makeTx();
  mockTransaction.mockImplementation(async (fn) => fn(tx));
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    name: "Tournament A",
    publicSlug: "tournament-a",
    status: "SETUP",
    registrationOpen: true,
    registrationDeadline: null,
    rulesVersion: null,
    privacyVersion: "v1",
    dateFrom: null,
    dateTo: null,
    location: null,
  });
  mockGetPortalEmail.mockResolvedValue("parent@example.com");
  // Direct (non-tx) creates must never run; make them loud if they do.
  mockRegistrationCreate.mockResolvedValue({ id: "reg-direct", status: "PENDING" });
});

function fakeRequest(body: object): Request {
  return {
    json: async () => body,
    url: "http://localhost:3000/api/public/tournaments/tournament-A/register",
  } as unknown as Request;
}

async function callRoute(body: object) {
  const { POST } = await import("../route");
  return (await POST(fakeRequest(body), {
    params: Promise.resolve({ slugOrId: "tournament-A" }),
  })) as unknown as { status: number; body: { error?: string } };
}

const johnDoe = {
  name: "John Doe",
  birthDate: "1990-05-01",
  acceptedPrivacyVersion: "v1",
};

describe("POST /register — duplicate guard (Bug A)", () => {
  it("creates the registration inside a transaction when no duplicate exists", async () => {
    const res = await callRoute(johnDoe);

    expect(res.status).toBe(201);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(tx.registration.create).toHaveBeenCalledTimes(1);
    // The non-transactional client must NOT be used for the create.
    expect(mockRegistrationCreate).not.toHaveBeenCalled();
  });

  it("returns 409 and creates nothing when the same body is POSTed twice (double-click)", async () => {
    // The first submit stored this playerData; the retry sees it as PENDING.
    tx.registration.findMany.mockResolvedValue([
      { playerData: { ...johnDoe, _userId: "user-1" } },
    ]);

    const res = await callRoute(johnDoe);

    expect(res.status).toBe(409);
    expect(tx.registration.create).not.toHaveBeenCalled();
    expect(mockRegistrationCreate).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("returns 409 when the player already exists in the tournament (withdrawn re-register)", async () => {
    tx.player.findMany.mockResolvedValue([
      {
        name: "John Doe",
        fideId: null,
        nationalId: null,
        pkz: null,
        dwzIndex: null,
        birthDate: new Date("1990-05-01T00:00:00Z"),
      },
    ]);

    const res = await callRoute(johnDoe);

    expect(res.status).toBe(409);
    expect(tx.registration.create).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("matches duplicates by FIDE-ID even when the display name differs", async () => {
    tx.registration.findMany.mockResolvedValue([
      { playerData: { name: "Jon Doe", fideId: "12345678" } },
    ]);

    const res = await callRoute({
      ...johnDoe,
      fideId: "12345678",
    });

    expect(res.status).toBe(409);
    expect(tx.registration.create).not.toHaveBeenCalled();
  });

  it("bulk: rejects the WHOLE submit (all-or-nothing) when one player duplicates an existing one", async () => {
    tx.player.findMany.mockResolvedValue([
      {
        name: "Kim Tran",
        fideId: null,
        nationalId: null,
        pkz: null,
        dwzIndex: null,
        birthDate: new Date("2012-03-01T00:00:00Z"),
      },
    ]);

    const res = await callRoute({
      registrant: { registrantRelationship: "PARENT", registrantName: "Parent" },
      consents: { acceptedPrivacyVersion: "v1" },
      players: [
        { name: "Anna Tran", birthDate: "2014-08-09" },
        { name: "Kim Tran", birthDate: "2012-03-01" },
      ],
    });

    expect(res.status).toBe(409);
    expect(mockRegistrationCreate).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("bulk: rejects when the SAME player appears twice within one submit", async () => {
    const res = await callRoute({
      registrant: { registrantRelationship: "PARENT", registrantName: "Parent" },
      consents: { acceptedPrivacyVersion: "v1" },
      players: [
        { name: "Kim Tran", birthDate: "2012-03-01" },
        { name: "Kim Tran", birthDate: "2012-03-01" },
      ],
    });

    expect(res.status).toBe(409);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("bulk: allows two different kids from the same mailbox (email is NOT the identity key)", async () => {
    const res = await callRoute({
      registrant: { registrantRelationship: "PARENT", registrantName: "Parent" },
      consents: { acceptedPrivacyVersion: "v1" },
      players: [
        { name: "Anna Tran", birthDate: "2014-08-09" },
        { name: "Kim Tran", birthDate: "2012-03-01" },
      ],
    });

    expect(res.status).toBe(201);
    expect(tx.registration.create).toHaveBeenCalledTimes(2);
  });

  it("only PENDING and WAITLISTED registrations block — a REJECTED one must not (re-register after rejection)", async () => {
    await callRoute(johnDoe);

    expect(tx.registration.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tournamentId: "tournament-A",
          status: { in: ["PENDING", "WAITLISTED"] },
        }),
      }),
    );
  });

  it("a mid-loop failure aborts the whole submit: 500, no email, no partial response", async () => {
    tx.registration.create
      .mockResolvedValueOnce({ id: "reg-1", status: "PENDING" })
      .mockRejectedValueOnce(new Error("db connection lost"));

    const res = await callRoute({
      registrant: { registrantRelationship: "PARENT", registrantName: "Parent" },
      consents: { acceptedPrivacyVersion: "v1" },
      players: [
        { name: "Anna Tran", birthDate: "2014-08-09" },
        { name: "Kim Tran", birthDate: "2012-03-01" },
      ],
    });

    expect(res.status).toBe(500);
    expect(mockSendEmail).not.toHaveBeenCalled();
    // All creates went through the transaction client — rollback discards them.
    expect(mockRegistrationCreate).not.toHaveBeenCalled();
  });
});
