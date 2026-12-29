import { describe, expect, test, vi } from "vitest";
import { reviewRegistration, reviewRegistrationsBulk, reviewTeamRegistration } from "../registration-api";

function jsonFetch(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}
type Call = [string, RequestInit | undefined];
const call = (f: ReturnType<typeof vi.fn>) => (f.mock.calls as unknown as Call[])[0];
const body = (f: ReturnType<typeof vi.fn>) => JSON.parse(String(call(f)[1]?.body));

describe("registration-api", () => {
  test("reviewRegistration PATCHes { status }, acknowledge only when there is any", async () => {
    const f = jsonFetch(200, {});
    await reviewRegistration("t1", "r1", "APPROVED", [], f);
    expect(call(f)[0]).toBe("/api/tournaments/t1/registrations/r1");
    expect(call(f)[1]?.method).toBe("PATCH");
    expect(body(f)).toEqual({ status: "APPROVED" });
    const g = jsonFetch(200, {});
    await reviewRegistration("t1", "r1", "APPROVED", ["LATE_ENTRY_FIDE_BYE"], g);
    expect(body(g)).toEqual({ status: "APPROVED", acknowledge: ["LATE_ENTRY_FIDE_BYE"] });
  });

  test("reviewRegistrationsBulk POSTs { ids, status } and reads processed", async () => {
    const f = jsonFetch(200, { processed: 2, status: "APPROVED" });
    const res = await reviewRegistrationsBulk("t1", ["r1", "r2"], "APPROVED", [], f);
    expect(call(f)[0]).toBe("/api/tournaments/t1/registrations/bulk");
    expect(call(f)[1]?.method).toBe("POST");
    expect(body(f)).toEqual({ ids: ["r1", "r2"], status: "APPROVED" });
    expect(res.ok && res.data.processed).toBe(2);
  });

  test("a 409 hands the explained block on", async () => {
    const block = { code: "ENTRY_TOURNAMENT_COMPLETED", reason: "finished", workarounds: [] };
    const f = jsonFetch(409, { error: "finished", code: "ENTRY_TOURNAMENT_COMPLETED", block });
    const res = await reviewRegistrationsBulk("t1", ["r1"], "APPROVED", [], f);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(409);
      expect(res.body?.block).toMatchObject({ code: "ENTRY_TOURNAMENT_COMPLETED" });
    }
  });

  test("reviewTeamRegistration PATCHes the team registration", async () => {
    const f = jsonFetch(200, {});
    await reviewTeamRegistration("t1", "tr1", "REJECTED", [], f);
    expect(call(f)[0]).toBe("/api/tournaments/t1/team-registrations/tr1");
    expect(call(f)[1]?.method).toBe("PATCH");
    expect(body(f)).toEqual({ status: "REJECTED" });
  });
});
