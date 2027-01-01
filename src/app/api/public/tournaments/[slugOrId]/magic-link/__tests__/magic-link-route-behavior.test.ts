/**
 * Behavioral suite for POST /magic-link. Batch 14 covers createMagicLinkToken's
 * internal hourly cap; this suite covers the ROUTE wiring: gate order, email
 * normalization before the token lib is called, the 429 mapping of the cap,
 * and that the raw token only ever travels inside the email — in the verify
 * URL of the API route (`/api/public/tournaments/<publicSlug or id>/portal/verify`;
 * a page-route URL once answered 404).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/address-limit", () => ({ addressMayTry: vi.fn(async () => true) }));
vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...args: unknown[]) => mockResolve(...args),
}));

const mockCreateMagicLinkToken = vi.fn();
vi.mock("@/lib/magic-link", () => ({
  createMagicLinkToken: (...args: unknown[]) =>
    mockCreateMagicLinkToken(...args),
}));

const mockSendEmail = vi.fn();
vi.mock("@/lib/email", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

const mockMagicLinkEmail = vi.fn();
vi.mock("@/lib/email-templates", () => ({
  magicLinkEmail: (...args: unknown[]) => mockMagicLinkEmail(...args),
}));

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "https://openpairing.example"),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    name: "Open A",
    publicSlug: "open-a",
  });
  mockCreateMagicLinkToken.mockResolvedValue({ token: "raw-token-123" });
  mockMagicLinkEmail.mockResolvedValue("<html/>");
  mockSendEmail.mockResolvedValue(undefined);
});

async function callRoute(body: object) {
  const { POST } = await import("../route");
  return (await POST({ json: async () => body } as unknown as Request, {
    params: Promise.resolve({ slugOrId: "open-a" }),
  })) as unknown as {
    status: number;
    body: { error?: string; success?: boolean; token?: string };
  };
}

describe("POST /magic-link — behavior", () => {
  it("404s for an unknown tournament before any token work", async () => {
    mockResolve.mockResolvedValue(null);

    const res = await callRoute({ email: "a@b.de" });

    expect(res.status).toBe(404);
    expect(mockCreateMagicLinkToken).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("400s invalidEmailAddress for a non-email body", async () => {
    const res = await callRoute({ email: "not-an-email" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidEmailAddress");
    expect(mockCreateMagicLinkToken).not.toHaveBeenCalled();
  });

  it("lowercases the email BEFORE the token lib and the send", async () => {
    const res = await callRoute({ email: "Alice@Web.DE" });

    expect(res.status).toBe(200);
    expect(mockCreateMagicLinkToken).toHaveBeenCalledWith(
      "alice@web.de",
      "tournament-A",
    );
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "alice@web.de" }),
    );
  });

  it("rejects a whitespace-padded email at the schema (the route's trim never sees it)", async () => {
    // z.string().email() validates the RAW string, so "  a@b.de " is a 400 —
    // the route's .trim() only ever applies to already-clean addresses.
    const res = await callRoute({ email: "  alice@web.de " });

    expect(res.status).toBe(400);
    expect(mockCreateMagicLinkToken).not.toHaveBeenCalled();
  });

  it("maps the token lib's hourly-cap denial to 429 without sending mail (flood guard)", async () => {
    mockCreateMagicLinkToken.mockResolvedValue({
      error: "Too many magic link requests. Please try again later.",
    });

    const res = await callRoute({ email: "alice@web.de" });

    expect(res.status).toBe(429);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("puts the verify URL (with the raw token) in the email — and only there", async () => {
    const res = await callRoute({ email: "alice@web.de" });

    expect(res.status).toBe(200);
    expect(mockMagicLinkEmail).toHaveBeenCalledWith(
      "Open A",
      "https://openpairing.example/api/public/tournaments/open-a/portal/verify?token=raw-token-123",
    );
    // The HTTP response must never echo the token (or the URL) back —
    // success is the only signal the caller gets.
    expect(JSON.stringify(res.body)).not.toContain("raw-token-123");
    expect(res.body).toEqual({ success: true });
  });

  it("falls back to the tournament id in the verify URL when no publicSlug", async () => {
    mockResolve.mockResolvedValue({
      id: "tournament-A",
      name: "Open A",
      publicSlug: null,
    });

    await callRoute({ email: "alice@web.de" });

    expect(mockMagicLinkEmail).toHaveBeenCalledWith(
      "Open A",
      expect.stringContaining("/tournaments/tournament-A/portal/verify"),
    );
  });
});
