import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { postMarkAbsent } from "../check-in-api";

/**
 * The check-in dashboard's "mark absent" request: the error body is read, so
 * a 409 MARK_ABSENT_AFTER_ROUND block (docs/plans/arbiter-flexibility.md,
 * Phase 4) reaches the dashboard, which shows it in the BlockedActionDialog.
 */
function mockFetch(status: number, body: unknown) {
  return vi.fn(async () =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
  );
}

describe("postMarkAbsent", () => {
  it("sends the exact request (the JSON Content-Type without a body, as before)", async () => {
    const f = mockFetch(200, { markedInactive: 3 });
    const res = await postMarkAbsent("t1", f);
    expect(res).toEqual({ ok: true, status: 200, data: { markedInactive: 3 } });
    expect(f.mock.calls[0]).toEqual([
      "/api/tournaments/t1/check-ins/mark-absent",
      expect.objectContaining({ method: "POST", headers: { "Content-Type": "application/json" } }),
    ]);
  });

  it("reads the error body: the block of a 409 arrives", async () => {
    const block = {
      code: "MARK_ABSENT_AFTER_ROUND",
      reason: "A round has already been played.",
      consequence: null,
      overridable: false,
      ack: null,
      workarounds: [],
    };
    const res = await postMarkAbsent("t1", mockFetch(409, { error: "x", code: "MARK_ABSENT_AFTER_ROUND", block }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.body.block).toEqual(block);
  });
});

describe("check-in-dashboard shows the block", () => {
  it("presents a 409 block in the BlockedActionDialog instead of the generic toast", () => {
    const src = readFileSync(resolve(process.cwd(), "src/components/tournament/check-in-dashboard.tsx"), "utf8");
    expect(src).toContain("postMarkAbsent(");
    expect(src).toContain("<BlockedActionDialog");
    expect(src).toMatch(/blockOf\(res\.body\)/);
  });
});
