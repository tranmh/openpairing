/**
 * The reads of a player move (`../load.ts`) against the recording client:
 * what each reads and what it makes of the rows.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);

import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import { db } from "@/lib/db";
import { findMoveReactivations, loadMoveSides, openGames } from "../load";

beforeEach(() => {
  recorder.reset();
});

describe("loadMoveSides", () => {
  it("both tournaments, both started counts (PENDING not counted) and the movers of the source, in that order", async () => {
    recorder.on("db.tournament.findUnique", (args) => ({ id: (args as { where: { id: string } }).where.id }));
    const counts = [2, 0];
    recorder.on("db.round.count", () => counts.shift());
    recorder.on("db.player.findMany", () => [{ id: "a1" }]);
    const [source, dest, sourceStarted, destStarted, players] = await loadMoveSides("ta", "tb", ["a1", "x"]);
    expect(recorder.log).toEqual([
      'db.tournament.findUnique {"select":["eventId","id","name","rrHostPlayerId"],"where":{"id":"ta"}}',
      'db.tournament.findUnique {"select":["eventId","id","name","status","type"],"where":{"id":"tb"}}',
      'db.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"ta"}}',
      'db.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"tb"}}',
      expect.stringMatching(/^db\.player\.findMany \{"select":\[.*"id".*"startingRank".*\],"where":\{"id":\{"in":\["a1","x"\]\},"tournamentId":"ta"\}\}$/),
    ]);
    expect([source, dest, sourceStarted, destStarted, players]).toEqual([{ id: "ta" }, { id: "tb" }, 2, 0, [{ id: "a1" }]]);
  });
});

describe("findMoveReactivations", () => {
  const person = (id: string, extra: { userId?: string; fideId?: string } = {}) => ({
    id,
    userId: extra.userId ?? null,
    fideId: extra.fideId ?? null,
    nationalId: null,
  });

  it("reads the target's withdrawn rows and the source's PLAYER_MOVED audits", async () => {
    recorder.on("db.player.findMany", () => []);
    recorder.on("db.tournamentAuditEvent.findMany", () => []);
    expect(await findMoveReactivations("ta", "tb", [person("a1")])).toEqual(new Map());
    expect(recorder.log).toEqual([
      'db.player.findMany {"select":["active","birthDate","fideId","id","name","nationalId","userId"],"where":{"active":false,"tournamentId":"tb"}}',
      'db.tournamentAuditEvent.findMany {"select":["payload"],"where":{"tournamentId":"ta","type":"PLAYER_MOVED"}}',
    ]);
  });

  it("the recorded move link first, then the identity keys; a target row goes to one mover only", async () => {
    recorder.on("db.player.findMany", () => [
      { id: "b1", active: false, userId: "u1", fideId: null, nationalId: null },
      { id: "b2", active: false, userId: null, fideId: "F9", nationalId: null },
    ]);
    // a1 came to the source from b2 (A → B → back), although its user matches b1.
    recorder.on("db.tournamentAuditEvent.findMany", () => [
      { payload: { meta: { fromTournamentId: "tb", moves: [{ sourcePlayerId: "b2", targetPlayerId: "a1" }] } } },
    ]);
    const map = await findMoveReactivations("ta", "tb", [
      person("a1", { userId: "u1" }),
      person("a2", { fideId: "F9" }),
      person("a3", { userId: "u1" }),
    ]);
    expect(map).toEqual(new Map([["a1", "b2"], ["a3", "b1"]]));
  });
});

describe("openGames", () => {
  it("the movers' unplayed games and boards in PAIRED / IN_PROGRESS rounds of the source: who, and the earliest round", async () => {
    recorder.on("db.pairing.findMany", () => [
      { whitePlayerId: "a1", blackPlayerId: "x", round: { roundNumber: 4 } },
      { whitePlayerId: "y", blackPlayerId: "a2", round: { roundNumber: 3 } },
    ]);
    recorder.on("db.boardPairing.findMany", () => [
      { whitePlayerId: "z", blackPlayerId: "a3", teamPairing: { round: { roundNumber: 2 } } },
    ]);
    const out = await openGames(db as never, "ta", ["a1", "a2", "a3"]);
    expect(out).toEqual({ players: ["a1", "a2", "a3"], round: 2 });
    expect(recorder.log[0]).toContain('"result":"NOT_PLAYED"');
    expect(recorder.log[0]).toContain('"round":{"status":{"in":["PAIRED","IN_PROGRESS"]},"tournamentId":"ta"}');
    expect(recorder.log[1]).toContain('"teamPairing":{"round":{"status":{"in":["PAIRED","IN_PROGRESS"]},"tournamentId":"ta"}}');
  });

  it("no open game: nobody, round Infinity", async () => {
    recorder.on("db.pairing.findMany", () => []);
    recorder.on("db.boardPairing.findMany", () => []);
    expect(await openGames(db as never, "ta", ["a1"])).toEqual({ players: [], round: Infinity });
  });
});
