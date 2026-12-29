import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `loadLeagueTableNotes` (Phase 2b review findings 1 / 12): the footnotes
 * every surface shows under a division's table, reading only what the rows
 * call for.
 */
vi.mock("@/lib/db", () => ({
  db: { tournament: { findUnique: vi.fn() }, teamPenalty: { findMany: vi.fn() } },
}));

import { db } from "@/lib/db";
import { loadLeagueTableNotes } from "../penalties";

const mocked = vi.mocked(db, { partial: true, deep: true });

beforeEach(() => vi.clearAllMocks());

describe("loadLeagueTableNotes", () => {
  it("no deduction, no withdrawn team: no query, no note", async () => {
    expect(await loadLeagueTableNotes("t", [{ teamId: "a", name: "A" }])).toEqual([]);
    expect(mocked.tournament.findUnique).not.toHaveBeenCalled();
    expect(mocked.teamPenalty.findMany).not.toHaveBeenCalled();
  });

  it("a penalty in effect, the § 15 (6) deduction and withdrawn teams last", async () => {
    mocked.tournament.findUnique.mockResolvedValue({ leagueWithdrawnLast: true } as never);
    mocked.teamPenalty.findMany.mockResolvedValue([
      { id: "p1", teamId: "b", matchPoints: 2, boardPoints: 0, reason: "No-show", decidedOn: new Date("2026-03-01"), fromRound: 3, team: { name: "B" } },
      { id: "p2", teamId: "b", matchPoints: 1, boardPoints: 0, reason: "Late", decidedOn: new Date("2026-04-01"), fromRound: 9, team: { name: "B" } },
    ] as never);
    const notes = await loadLeagueTableNotes(
      "t",
      [
        { teamId: "a", name: "A", forfeitDeduction: 1.5 },
        { teamId: "b", name: "B", penalty: { matchPoints: 2, boardPoints: 0 } },
        { teamId: "w", name: "W", withdrawn: true },
      ],
      5,
    );
    expect(notes.map((n) => n.key)).toEqual(["penalty", "forfeitDeduction", "withdrawnLast"]);
    expect(notes[0].params).toMatchObject({ team: "B", matchPoints: "2", reason: "No-show" });
  });

  it("the caller's withdrawn-last setting spares the tournament read", async () => {
    const notes = await loadLeagueTableNotes("t", [{ teamId: "w", name: "W", withdrawn: true }], undefined, false);
    expect(notes).toEqual([]);
    expect(mocked.tournament.findUnique).not.toHaveBeenCalled();
  });
});
