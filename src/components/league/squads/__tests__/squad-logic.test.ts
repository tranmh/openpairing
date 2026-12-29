import type { SeasonSquadsJson } from "@/lib/league/squad-route";
import { squadEntryFormSchema, squadSettingsFormSchema } from "@/lib/validations/lineup";
import { appearancesText, clubEntries, entryBody, entryFormValues, EMPTY_ENTRY_FORM, movedOrder, settingsBody, settingsFormValues, type SquadEntryJson } from "../squad-logic";
import { confirmParticipation, createSquadEntry, deleteSquadEntry, patchSquadEntry, reorderSquad, saveSquadSettings } from "../squad-api";
import { lineupRulesForm, lineupRulesText } from "@/components/tournament/form/lineup-rules-logic";
import { fakeApi } from "@/test/fake-api";

const entry = (id: string, clubId: string, rank: number) => ({ id, leagueClubId: clubId, rank }) as unknown as SquadEntryJson;

describe("squad-logic", () => {
  test("a club's entries in rank order; a move swaps neighbours", () => {
    const json = { entries: [entry("b", "c1", 2), entry("x", "c2", 1), entry("a", "c1", 1)] } as unknown as SeasonSquadsJson;
    expect(clubEntries(json, "c1").map((e) => e.id)).toEqual(["a", "b"]);
    expect(movedOrder(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(movedOrder(["a", "b", "c"], "c", 1)).toBeNull();
    expect(movedOrder(["a"], "z", 1)).toBeNull();
  });

  test("the entry form: empty strings become null, a team number makes a regular", () => {
    const v = { ...EMPTY_ENTRY_FORM, name: " Ann ", teamNumber: "2", ratingNational: "1850", validUntil: "2027-05-01" };
    expect(squadEntryFormSchema.safeParse(v).success).toBe(true);
    expect(entryBody(v)).toEqual({
      name: "Ann",
      birthDate: null,
      fideId: null,
      nationalId: null,
      ratingNational: 1850,
      teamNumber: 2,
      reserveTeamNumber: null,
      reserveRank: null,
      isGuest: false,
      validFrom: null,
      validUntil: "2027-05-01",
    });
    // A reserve of a higher team (SVW WTO § 12 (3)): its own team number and place on that list.
    expect(entryBody({ ...v, reserveTeamNumber: "1", reserveRank: "3" })).toMatchObject({ teamNumber: 2, reserveTeamNumber: 1, reserveRank: 3 });
    // Regular and reserve of the same team: refused by the form.
    expect(squadEntryFormSchema.safeParse({ ...v, reserveTeamNumber: "2" }).success).toBe(false);
    expect(squadEntryFormSchema.safeParse({ ...v, validFrom: "2027-06-01" }).success).toBe(false);
    expect(squadEntryFormSchema.safeParse({ ...v, teamNumber: "31" }).success).toBe(false);
    const back = entryFormValues({ ...entry("a", "c", 1), name: "Ann", birthDate: null, fideId: null, nationalId: null, ratingNational: 0, teamNumber: null, isGuest: true, validFrom: "2026-09-01T00:00:00.000Z", validUntil: null } as never);
    expect(back).toMatchObject({ teamNumber: "", ratingNational: "", isGuest: true, validFrom: "2026-09-01" });
  });

  test("the settings form", () => {
    const season = { id: "s", squadDeadline: "2026-09-01", participationDeadline: null };
    const v = settingsFormValues(season);
    expect(squadSettingsFormSchema.safeParse(v).success).toBe(true);
    expect(settingsBody(v)).toEqual({ squadDeadline: "2026-09-01", participationDeadline: null });
  });

  test("appearances per club team", () => {
    expect(appearancesText({ 2: 1, 1: 3 })).toBe("1: 3 · 2: 1");
  });

  test("the division's lineup rules as JSON text: only what differs from the defaults", () => {
    const form = lineupRulesForm(null);
    expect(lineupRulesText(form)).toBeNull();
    const text = lineupRulesText({ ...form, enabled: { ...form.enabled, tooHigh: false }, minPlayers: 6 });
    expect(JSON.parse(text!)).toEqual({ rules: { tooHigh: false }, minPlayers: 6 });
    expect(lineupRulesForm(text).enabled.tooHigh).toBe(false);
  });
});

describe("squad-api", () => {
  test("URL, method and body of each request", async () => {
    const api = fakeApi();
    api.on("POST", "/api/league/seasons/s/squads", { status: 201, body: { id: "e" } });
    api.on("PATCH", "/api/league/seasons/s/squads/e", { status: 200, body: {} });
    api.on("DELETE", "/api/league/seasons/s/squads/e", { status: 204 });
    api.on("PUT", "/api/league/seasons/s/squads/order", { status: 200, body: { ok: true } });
    api.on("PUT", "/api/league/seasons/s/squad-settings", { status: 200, body: {} });
    api.on("PUT", "/api/tournaments/t/teams/tm/participation", { status: 200, body: {} });
    await createSquadEntry("s", { leagueClubId: "c", name: "Ann", approve: true }, ["SQUAD_AFTER_DEADLINE"]);
    await patchSquadEntry("s", "e", { status: "APPROVED" }, []);
    expect((await deleteSquadEntry("s", "e")).ok).toBe(true);
    await reorderSquad("s", "c", ["e", "f"]);
    await saveSquadSettings("s", { squadDeadline: null });
    await confirmParticipation("t", "tm", true, []);
    expect(api.mutations().map((r) => [r.method, r.url, r.body])).toEqual([
      ["POST", "/api/league/seasons/s/squads", { leagueClubId: "c", name: "Ann", approve: true, acknowledge: ["SQUAD_AFTER_DEADLINE"] }],
      ["PATCH", "/api/league/seasons/s/squads/e", { status: "APPROVED", acknowledge: [] }],
      ["DELETE", "/api/league/seasons/s/squads/e", undefined],
      ["PUT", "/api/league/seasons/s/squads/order", { leagueClubId: "c", entryIds: ["e", "f"] }],
      ["PUT", "/api/league/seasons/s/squad-settings", { squadDeadline: null }],
      ["PUT", "/api/tournaments/t/teams/tm/participation", { confirmed: true, acknowledge: [] }],
    ]);
    vi.unstubAllGlobals();
  });
});
