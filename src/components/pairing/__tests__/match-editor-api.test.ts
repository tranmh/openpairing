import { describe, expect, it, vi } from "vitest";
import { loadPlayerParticipants, loadTeamParticipants } from "../match-editor-api";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("match editor participants", () => {
  it("teams: GET …/teams, withdrawn marked", async () => {
    const f = vi.fn(async () =>
      jsonResponse(200, [
        { id: "a", name: "A", active: true },
        { id: "w", name: "W", active: false },
      ]),
    );
    expect(await loadTeamParticipants("t1", f)).toEqual([
      { id: "a", name: "A", withdrawn: false },
      { id: "w", name: "W", withdrawn: true },
    ]);
    expect(f.mock.calls[0]).toEqual(["/api/tournaments/t1/teams"]);
  });

  it("players: GET …/players in starting order, withdrawn marked", async () => {
    const f = vi.fn(async () =>
      jsonResponse(200, [
        { id: "b", name: "B", active: false, startingRank: 2 },
        { id: "a", name: "A", active: true, startingRank: 1 },
      ]),
    );
    expect(await loadPlayerParticipants("t1", f)).toEqual([
      { id: "a", name: "A", withdrawn: false },
      { id: "b", name: "B", withdrawn: true },
    ]);
    expect(f.mock.calls[0]).toEqual(["/api/tournaments/t1/players"]);
  });

  it("a failed load is an empty list", async () => {
    expect(await loadTeamParticipants("t1", vi.fn(async () => new Response("x", { status: 500 })))).toEqual([]);
  });
});
