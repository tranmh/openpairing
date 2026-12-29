import { describe, expect, it } from "vitest";
import { TOURNAMENT_PUSH_FIELDS, SYNC_MODELS } from "../sync-columns";
import { TOURNAMENT_CLONEABLE_FIELDS } from "@/lib/tournament-cloneable-fields";
import { BOARD_PAIRING_BACKUP_FIELDS, MATCH_LINEUP_BACKUP_FIELDS, TEAM_BACKUP_FIELDS, TEAM_PAIRING_BACKUP_FIELDS } from "@/lib/backup-fields";
import { readSquadSnapshot, squadFactsOf, type SquadListEntry } from "@/lib/league/lineup-entries";
import { buildSquadSnapshot } from "@/lib/league/squad-store";
import { onTeamList, sideTeamList } from "@/lib/league/lineup-rules";

/**
 * League WTO port, phase 8: what the offline sync does with the columns the
 * port added (docs/plans/league-wto-port.md, data model). The tables
 * themselves are pinned against Prisma by `sync-columns.test.ts` and
 * `backup-fields.test.ts`; this file pins each column's decision.
 */

describe("the division's settings travel with the payload", () => {
  it.each(["leagueReportMode", "leagueSquadRules", "relegationMax"])("%s is a setting, not a push-decided column", (field) => {
    expect(TOURNAMENT_CLONEABLE_FIELDS).toContain(field);
    expect(TOURNAMENT_PUSH_FIELDS).not.toHaveProperty(field);
  });
});

describe("rows below the tournament", () => {
  it("Team.secondLeagueClubId is server-kept like leagueClubId (a link outside the tournament)", () => {
    expect(TEAM_BACKUP_FIELDS.secondLeagueClubId).toMatchObject({ kind: "sameTournament" });
    expect(TEAM_BACKUP_FIELDS.leagueClubId).toMatchObject({ kind: "sameTournament" });
    expect(SYNC_MODELS.Team.why).toContain("secondLeagueClubId");
  });

  it("MatchLineup.findings and both withdrawal flags travel", () => {
    expect(MATCH_LINEUP_BACKUP_FIELDS.findings).toEqual({ kind: "carryJson" });
    expect(TEAM_PAIRING_BACKUP_FIELDS.withdrawalForfeit).toEqual({ kind: "carry" });
    expect(BOARD_PAIRING_BACKUP_FIELDS.withdrawalForfeit).toEqual({ kind: "carry" });
    expect(SYNC_MODELS.MatchLineup.kind).toBe("carried");
    expect(SYNC_MODELS.TeamPairing.kind).toBe("carried");
    expect(SYNC_MODELS.BoardPairing.kind).toBe("carried");
  });

  it("SquadEntry is the season's, never a tournament row the sync carries", () => {
    expect(SYNC_MODELS).not.toHaveProperty("SquadEntry");
  });
});

describe("the squad snapshot carries the reserve places (SVW WTO § 12 (1), (3))", () => {
  const entry = (id: string, rank: number, teamNumber: number | null, reserveTeamNumber: number | null, reserveRank: number | null): SquadListEntry => ({
    id,
    rank,
    name: id,
    teamNumber,
    reserveTeamNumber,
    reserveRank,
    isGuest: false,
    status: "APPROVED",
    validFrom: null,
    validUntil: null,
    ratingNational: 0,
    ratingInternational: 0,
    title: null,
    fideId: null,
    nationalId: null,
    pkz: null,
    dwzIndex: null,
    birthDate: "1990-01-01",
    federation: "GER",
    sex: "M",
    email: "x@club.test",
  });
  // Team 1's list: its regulars R1, R2, then the reserves by reserveRank (S2 before S1), a team-2 regular each.
  const live = [entry("R1", 1, 1, null, null), entry("R2", 2, 1, null, null), entry("S1", 3, 2, 1, 2), entry("S2", 4, 2, 1, 1), entry("X", 5, 2, null, null)];

  it("the binary reads the same team list from the snapshot as the server from the live rows", () => {
    const snapshot = readSquadSnapshot(JSON.parse(JSON.stringify(buildSquadSnapshot(live, new Date("2026-12-01T00:00:00Z")))))!;
    expect(snapshot.entries.map((e) => [e.id, e.reserveTeamNumber, e.reserveRank])).toEqual(live.map((e) => [e.id, e.reserveTeamNumber, e.reserveRank]));
    // No contact data in the snapshot (review M2).
    expect(snapshot.entries.every((e) => e.email === null && e.birthDate === null)).toBe(true);

    const list = (entries: readonly SquadListEntry[]) => sideTeamList({ teamNumber: 1, squad: entries.map(squadFactsOf) }).map((f) => f.entryId);
    expect(list(snapshot.entries)).toEqual(["R1", "R2", "S2", "S1"]);
    expect(list(snapshot.entries)).toEqual(list(live));
    // Rule `teamList`: a reserve of team 1 is on its list, a regular of team 2 only is not.
    const byId = new Map(snapshot.entries.map((e) => [e.id, squadFactsOf(e)]));
    expect(onTeamList(byId.get("S1")!, 1)).toBe(true);
    expect(onTeamList(byId.get("X")!, 1)).toBe(false);
  });
});
