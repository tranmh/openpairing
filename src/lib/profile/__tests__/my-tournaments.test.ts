import { describe, it, expect } from "vitest";
import { partitionMyTournamentRows, summarizeMyTournaments } from "../my-tournaments";

type Status = "SETUP" | "IN_PROGRESS" | "COMPLETED";

function row(id: string, tournamentId: string, status: Status, extra: Record<string, unknown> = {}) {
  return {
    id,
    active: true,
    withdrawnAt: null as Date | null,
    tournamentId,
    name: "Anna Example",
    birthDate: null,
    userId: "u1",
    fideId: null,
    nationalId: null,
    pkz: null,
    dwzIndex: null,
    email: null,
    tournament: { id: tournamentId, name: `Open ${tournamentId}`, status, eventId: "ev1" as string | null },
    ...extra,
  };
}

describe("/me — a player moved within an event (Phase 4 move)", () => {
  // A keeps a withdrawn row, B has the new active row; both are linked to the account.
  const a = row("pA", "A", "IN_PROGRESS", { active: false, withdrawnAt: new Date("2026-11-20") });
  const b = row("pB", "B", "IN_PROGRESS");

  it("counts the event once in Tournaments and Active tournaments", () => {
    const s = summarizeMyTournaments([a, b]);
    expect(s.totalTournaments).toBe(1);
    expect(s.activeTournamentsCount).toBe(1);
    expect(s.movedTo.get("pA")).toBe("Open B");
  });

  it("lists A not as an active tournament (its portal shows active players only) but under past, B as active", () => {
    const s = summarizeMyTournaments([a, b]);
    const { active, past } = partitionMyTournamentRows([a, b], s.movedTo);
    expect(active.map((r) => r.id)).toEqual(["pB"]);
    expect(past.map((r) => r.id)).toEqual(["pA"]);
  });

  it("a normal withdrawn player without a second row counts and stays listed as before", () => {
    const s = summarizeMyTournaments([a]);
    expect(s.totalTournaments).toBe(1);
    expect(s.activeTournamentsCount).toBe(1);
    expect(s.movedTo.size).toBe(0);
    expect(partitionMyTournamentRows([a], s.movedTo).active.map((r) => r.id)).toEqual(["pA"]);
  });

  it("two children managed by one account in one event stay two entries", () => {
    const kid1 = row("k1", "A", "IN_PROGRESS", { name: "Lena", active: false, withdrawnAt: new Date() });
    const kid2 = row("k2", "B", "IN_PROGRESS", { name: "Tom" });
    const s = summarizeMyTournaments([kid1, kid2]);
    expect(s.totalTournaments).toBe(2);
    expect(s.movedTo.size).toBe(0);
  });

  it("completed tournaments: counted, not active, listed under past", () => {
    const done = row("pC", "C", "COMPLETED", { tournament: { id: "C", name: "Open C", status: "COMPLETED", eventId: null } });
    const s = summarizeMyTournaments([done, b]);
    expect(s.totalTournaments).toBe(2);
    expect(s.activeTournamentsCount).toBe(1);
    const { active, past } = partitionMyTournamentRows([done, b], s.movedTo);
    expect(active.map((r) => r.id)).toEqual(["pB"]);
    expect(past.map((r) => r.id)).toEqual(["pC"]);
  });
});
