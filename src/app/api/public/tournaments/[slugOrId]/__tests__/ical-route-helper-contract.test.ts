/**
 * GET /api/public/tournaments/[slugOrId]/ical — route-helper contract
 * (docs/plans/api-route-helpers-sweep-guide.md).
 *
 * Before the conversion the handler's own try/catch also caught the
 * resolver's notFound(), so an unknown/unpublished slug answered a plain-text
 * 500 "Internal server error". Under route() that 500 would alert the admin on
 * every bad URL, so the notFound() now propagates to Next (empty-body 404),
 * like every other public tournament route. Behaviour change outside the
 * three approved ones — kept in its own commit.
 *
 * Approved changes: the calendar build-error 500 keeps its `{ error }` JSON
 * body via errorResponse and now alerts; any other failure answers the JSON
 * `{ error: common.internalServerError }` with an alert (was a plain-text
 * "Internal server error"). The success response is unchanged.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { notFound } from "next/navigation";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const m = vi.hoisted(() => ({ resolve: vi.fn(), buildSingleEvent: vi.fn() }));
vi.mock("@/lib/public/resolve-tournament", () => ({
  resolvePublicTournament: (...a: unknown[]) => m.resolve(...a),
}));
vi.mock("@/lib/landing/ical", () => ({
  buildSingleEvent: (...a: unknown[]) => m.buildSingleEvent(...a),
}));
vi.mock("@/lib/landing/base-url", () => ({
  getBaseUrl: () => "https://example.test",
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../ical/route";

const LABEL = "GET /api/public/tournaments/[slugOrId]/ical";
const req = () => new Request("http://localhost/api/public/tournaments/spring-open/ical");
const ctx = { params: Promise.resolve({ slugOrId: "spring-open" }) };

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  m.resolve.mockResolvedValue({
    id: "t1",
    name: "Spring Open",
    publicSlug: "spring-open",
    dateFrom: null,
    dateTo: null,
    location: null,
  });
  m.buildSingleEvent.mockReturnValue({ value: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n", error: undefined });
});

describe("GET ical", () => {
  it("unknown / unpublished slug → the resolver's notFound() propagates to Next (404, was a 500), no alert", async () => {
    let nf: unknown;
    try {
      notFound();
    } catch (err) {
      nf = err;
    }
    m.resolve.mockImplementation(async () => {
      throw nf;
    });
    await expect(GET(req(), ctx)).rejects.toBe(nf);
    expect(notifyAdmin).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("success → the calendar file with its headers, unchanged", async () => {
    const res = await GET(req(), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="spring-open.ics"');
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300, s-maxage=600");
    expect(await res.text()).toBe("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n");
  });

  it("calendar build error → 500 keeps its { error } JSON body and alerts", async () => {
    m.buildSingleEvent.mockReturnValue({ value: undefined, error: "ics build failed" });
    const res = await GET(req(), ctx);
    expect(res.status).toBe(500);
    expect(res.headers.get("Content-Type")).toMatch(/application\/json/);
    expect(await res.json()).toEqual({ error: "ics build failed" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: LABEL, status: 500 },
    });
  });

  it("unexpected failure → JSON 500 common.internalServerError with an alert (was plain text)", async () => {
    m.resolve.mockRejectedValue(new Error("db down"));
    const res = await GET(req(), ctx);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: LABEL, status: 500 },
    });
  });
});
