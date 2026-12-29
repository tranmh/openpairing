import { describe, expect, it, vi } from "vitest";
import { patchTeamActive, patchTeamWithdrawal } from "../team-active-request";

describe("patchTeamActive — withdraw / reinstate a team", () => {
  it("sends PATCH { active }", async () => {
    const f = vi.fn(async () => new Response(null, { status: 200 }));
    const res = await patchTeamActive("t1", "team1", false, f);
    expect(res.ok).toBe(true);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/teams/team1",
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: false }) },
    ]);
  });

  it("F-A3: hands on the notice of a reinstatement while a Swiss team round is paired", async () => {
    const notice = { code: "REINSTATED_OPEN_ROUND", reason: "Round 2 …" };
    const f = vi.fn(async () =>
      new Response(JSON.stringify({ id: "team1", notice }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    const res = await patchTeamActive("t1", "team1", true, f);
    expect(res).toMatchObject({ ok: true, data: { notice } });
  });

  it("hands on the server's error message", async () => {
    const f = vi.fn(async () =>
      new Response(JSON.stringify({ error: "nope" }), { status: 404, headers: { "Content-Type": "application/json" } }),
    );
    const res = await patchTeamActive("t1", "team1", true, f);
    expect(res).toMatchObject({ ok: false, status: 404, error: "nope" });
  });
});

describe("patchTeamWithdrawal — the withdraw dialog (P7)", () => {
  it("sends the dialog's body as given", async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 200 }));
    await patchTeamWithdrawal("t1", "team1", { active: false, withdrawnAfterRound: 4 }, f);
    await patchTeamWithdrawal("t1", "team1", { withdrawnAfterRound: null }, f);
    expect(f.mock.calls.map((c) => [c[0], c[1]?.method, c[1]?.body])).toStrictEqual([
      ["/api/tournaments/t1/teams/team1", "PATCH", JSON.stringify({ active: false, withdrawnAfterRound: 4 })],
      ["/api/tournaments/t1/teams/team1", "PATCH", JSON.stringify({ withdrawnAfterRound: null })],
    ]);
  });
});
