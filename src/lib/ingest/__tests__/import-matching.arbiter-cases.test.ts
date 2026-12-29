import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { GameResult, RoundStatus } from "@/generated/prisma/client";
import type { TrfImportPlayer } from "@/lib/trf/transform";
import { sha256, sha256Bytes } from "../hash";
import {
  OWN_DATA_COLUMN_DEFAULTS,
  OWN_DATA_RELATIONS,
  birthCompatible,
  hasOwnPlayerData,
  matchPlayers,
  normId,
  normName,
  overwriteSupportsType,
  ownedValuesOf,
  planSwtOverwrite,
  type CurrentPlayer,
  type OverwriteRefusal,
  type OwnDataRow,
} from "../overwrite-plan";
import { overwriteRefusalWorkarounds, renderOverwriteRefusal } from "../overwrite-explain";
import { importPlayerData, validateImportTournament } from "../persist";
import { importedTeamRoundStatus } from "../persist-team";
import type { TeamImportRound } from "../team-import";
import { tournamentDefaults } from "@/lib/validations/tournament";
import { buildIndividual, createdState, parseIncoming, sp } from "./swt-spec";

/**
 * The arbiter updates a running tournament from a new `.SWT` (and imports
 * files): which player of the file is which player here — never guessed —
 * and the pure pieces of the import sinks.
 */

// ─────────────────────────────────────────────────────────── helpers

function inc(pn: number, name: string, extra: Partial<TrfImportPlayer> = {}): TrfImportPlayer {
  return { name, ratingNational: 0, ratingInternational: 0, startingRank: pn, pairingNumber: pn, ...extra };
}

function cur(id: string, name: string, extra: Partial<CurrentPlayer> = {}): CurrentPlayer {
  return {
    id,
    name,
    fideId: null,
    pkz: null,
    nationalId: null,
    birthDate: null,
    club: null,
    ratingNational: 0,
    ratingInternational: 0,
    federation: null,
    sex: null,
    startingRank: 1,
    active: true,
    linked: { user: false, registration: false, checkIn: false },
    ownData: false,
    ...extra,
  };
}

const pairsOf = (r: ReturnType<typeof matchPlayers>) => Object.fromEntries([...r.pairs].map(([pn, m]) => [pn, `${m.id}:${m.by}`]));

// ─────────────────────────────────────────────────────────── normalisation

describe("normId — what counts as no id", () => {
  it.each([
    [null, ""],
    [undefined, ""],
    ["", ""],
    ["   ", ""],
    ["0", ""],
    ["0000000", ""],
    ["-", ""],
    ["0 - 0", ""],
    [" 4611111 ", "4611111"],
    ["01234", "01234"],
    ["C0101-17", "C0101-17"],
  ])("%j → %j", (raw, expected) => {
    expect(normId(raw)).toBe(expected);
  });
});

describe("normName — the same name written differently", () => {
  it.each([
    ["Müller,Jörg", "müller,jörg"],
    ["  MÜLLER ,  Jörg  ", "müller,jörg"],
    ["Müller,\tJörg", "müller,jörg"],
    ["Müller,Jörg", "müller,jörg"],
    ["van  der   Berg, Jan", "van der berg,jan"],
    [null, ""],
  ])("%j → %j", (raw, expected) => {
    expect(normName(raw)).toBe(expected);
  });

  it("a name with and without the comma stay different names", () => {
    expect(normName("Müller Jörg")).not.toBe(normName("Müller, Jörg"));
  });
});

describe("birthCompatible", () => {
  it.each([
    ["2014-06-14", "2014-06-14", true],
    ["2014-01-01", "2014-06-14", true],
    ["2014-06-14", "2014-01-01", true],
    ["2014-01-01", "2015-01-01", false],
    ["2014-06-14", "2014-06-15", false],
    ["2014-01-01", "2015-06-14", false],
    [null, "2014-06-14", true],
    ["2014-06-14", "", true],
  ])("%j vs %j → %s", (a, b, expected) => {
    expect(birthCompatible(a, b)).toBe(expected);
  });
});

describe("ownedValuesOf — what a fresh import would store", () => {
  it("empty strings become null, a missing active flag is active, ratings default to 0", () => {
    expect(ownedValuesOf({ name: "A", startingRank: 3, pairingNumber: 3, club: "", fideId: "", ratingNational: undefined as unknown as number, ratingInternational: 0 })).toEqual({
      name: "A",
      ratingNational: 0,
      ratingInternational: 0,
      club: null,
      fideId: null,
      pkz: null,
      nationalId: null,
      federation: null,
      sex: null,
      birthDate: null,
      startingRank: 3,
      active: true,
    });
  });

  it("a withdrawn player of the file stays inactive", () => {
    expect(ownedValuesOf(inc(1, "A", { active: false })).active).toBe(false);
  });
});

describe("overwriteSupportsType — all seven tournament types", () => {
  it.each([
    ["SWISS", true],
    ["ROUND_ROBIN", true],
    ["SWISS_TEAM", true],
    ["RR_TEAM", true],
    ["WAM", false],
    ["KNOCKOUT", false],
    ["KNOCKOUT_TEAM", false],
  ] as const)("%s → %s", (type, supported) => {
    expect(overwriteSupportsType(type)).toBe(supported);
  });
});

describe("hasOwnPlayerData", () => {
  const base = (): OwnDataRow =>
    ({
      ...OWN_DATA_COLUMN_DEFAULTS,
      _count: Object.fromEntries(OWN_DATA_RELATIONS.map((r) => [r, 0])),
    }) as unknown as OwnDataRow;

  it("every column at its default and no child rows: no data of its own", () => {
    expect(hasOwnPlayerData(base())).toBe(false);
  });

  it("an e-mail made of spaces only is still no data", () => {
    expect(hasOwnPlayerData({ ...base(), email: "   " })).toBe(false);
  });

  it.each([
    ["email", "a@b.de"],
    ["staffRemark", "paid cash"],
    ["claimCode", "X1"],
    ["preferredLocale", "en"],
    ["entryFeeStatus", "PAID"],
    ["photoConsent", true],
  ])("%s off its default (%j) is data of its own", (column, value) => {
    expect(hasOwnPlayerData({ ...base(), [column]: value } as OwnDataRow)).toBe(true);
  });

  it("one forbidden pair (a child row) is data of its own", () => {
    const row = base();
    expect(hasOwnPlayerData({ ...row, _count: { ...row._count, forbiddenAs1: 1 } })).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────── matchPlayers

describe("matchPlayers — one-to-one, strongest key first, never guessed", () => {
  it("a FIDE id matches whatever the name (a married name)", () => {
    const r = matchPlayers([inc(1, "Schmidt,Anna", { fideId: "4611111" })], [cur("x", "Meyer,Anna", { fideId: "4611111" })]);
    expect(pairsOf(r)).toEqual({ 1: "x:fideId" });
  });

  it("the same name and birth date but different FIDE ids: two people, no match", () => {
    const r = matchPlayers(
      [inc(1, "Meyer,Anna", { fideId: "4611111", birthDate: "1990-02-03" })],
      [cur("x", "Meyer,Anna", { fideId: "4622222", birthDate: "1990-02-03" })],
    );
    expect(r.pairs.size).toBe(0);
    expect(r.refusals).toEqual([]);
  });

  it("a FIDE id of zeros is no id: the name decides", () => {
    const r = matchPlayers([inc(1, "Meyer,Anna", { fideId: "0" })], [cur("x", "Meyer,Anna", { fideId: "0000000" })]);
    expect(pairsOf(r)).toEqual({ 1: "x:name" });
  });

  it("a PKZ matches when there is no FIDE id", () => {
    const r = matchPlayers([inc(1, "A", { pkz: "10234567" })], [cur("x", "B", { pkz: "10234567" })]);
    expect(pairsOf(r)).toEqual({ 1: "x:pkz" });
  });

  it("a PKZ that agrees is overruled by FIDE ids that differ", () => {
    const r = matchPlayers([inc(1, "A", { pkz: "1", fideId: "11" })], [cur("x", "A", { pkz: "1", fideId: "22" })]);
    expect(r.pairs.size).toBe(0);
  });

  it("the national id (ZPS-member) matches when FIDE id and PKZ are absent", () => {
    const r = matchPlayers([inc(1, "A", { nationalId: "C0101-17" })], [cur("x", "Other", { nationalId: "C0101-17" })]);
    expect(pairsOf(r)).toEqual({ 1: "x:nationalId" });
  });

  it("father and son of one name, told apart by the birth date", () => {
    const r = matchPlayers(
      [inc(1, "Weber,Paul", { birthDate: "1960-05-01" }), inc(2, "Weber,Paul", { birthDate: "1995-07-09" })],
      [cur("son", "Weber,Paul", { birthDate: "1995-07-09" }), cur("dad", "Weber,Paul", { birthDate: "1960-05-01" })],
    );
    expect(pairsOf(r)).toEqual({ 1: "dad:nameBirth", 2: "son:nameBirth" });
  });

  it("the name written with other spacing and case is the same name", () => {
    const r = matchPlayers([inc(1, "MÜLLER , Jörg")], [cur("x", "Müller,Jörg")]);
    expect(pairsOf(r)).toEqual({ 1: "x:name" });
  });

  it("a year of birth here, the full date in the file: still the same person", () => {
    const r = matchPlayers([inc(1, "Kurz,Eva", { birthDate: "2012-03-04" })], [cur("x", "Kurz,Eva", { birthDate: "2012-01-01" })]);
    expect(pairsOf(r)).toEqual({ 1: "x:name" });
  });

  it("the same name, birth years that differ: two people", () => {
    const r = matchPlayers([inc(1, "Kurz,Eva", { birthDate: "2012-01-01" })], [cur("x", "Kurz,Eva", { birthDate: "2013-01-01" })]);
    expect(r.pairs.size).toBe(0);
    expect(r.refusals).toEqual([]);
  });

  it("an empty name never matches an empty name", () => {
    const r = matchPlayers([inc(1, "")], [cur("x", "")]);
    expect(r.pairs.size).toBe(0);
  });

  it("one FIDE id twice in the file refuses with both rows named", () => {
    const r = matchPlayers([inc(1, "A", { fideId: "5" }), inc(2, "B", { fideId: "5" })], [cur("x", "A")]);
    expect(r.refusals).toEqual([
      expect.objectContaining({ code: "SWT_OVERWRITE_AMBIGUOUS", variant: "duplicateIdInFile", params: { field: "fideId", value: "5", names: "A / B" } }),
    ]);
  });

  it("one PKZ twice here refuses (duplicateIdHere)", () => {
    const r = matchPlayers([inc(1, "A")], [cur("x", "A", { pkz: "9" }), cur("y", "B", { pkz: "9" })]);
    expect(r.refusals.map((x) => x.variant)).toEqual(["duplicateIdHere"]);
  });

  it("ids that differ only by padding are one id", () => {
    const r = matchPlayers([inc(1, "A", { fideId: " 4611111" })], [cur("x", "Z", { fideId: "4611111 " })]);
    expect(pairsOf(r)).toEqual({ 1: "x:fideId" });
  });

  it("an empty field on both sides is no data: a 2 × 2 by name, one to one", () => {
    const r = matchPlayers([inc(1, "A"), inc(2, "B")], [cur("y", "B"), cur("x", "A")]);
    expect(pairsOf(r)).toEqual({ 1: "x:name", 2: "y:name" });
  });
});

// ─────────────────────────────────────────────────────────── planSwtOverwrite corners

describe("planSwtOverwrite — results and rounds", () => {
  const P = [sp("Anders"), sp("Berger"), sp("Conrad"), sp("Decker")];

  it("every forfeit kind uploaded twice: unchanged", () => {
    const f = parseIncoming(
      buildIndividual({
        players: P,
        rounds: [{ games: [{ w: "Anders", b: "Berger", r: "+-" }, { w: "Conrad", b: "Decker", r: "--" }] }, { games: [{ w: "Berger", b: "Conrad", r: "-+" }, { w: "Decker", b: "Anders", r: "½" }] }],
      }),
    );
    const plan = planSwtOverwrite(createdState(f), f);
    expect(plan.ok && plan.report.unchanged).toBe(true);
  });

  it("two results of round 1 corrected: round 1 changed with 2 results, pairings the same", () => {
    const spec = (r1: "1-0" | "0-1", r2: "½" | "1-0") => ({
      players: P,
      rounds: [{ games: [{ w: "Anders", b: "Berger", r: r1 }, { w: "Conrad", b: "Decker", r: r2 }] }],
    });
    const before = parseIncoming(buildIndividual(spec("1-0", "½")));
    const now = parseIncoming(buildIndividual(spec("0-1", "1-0")));
    const plan = planSwtOverwrite(createdState(before), now);
    if (!plan.ok) throw new Error("refused");
    expect(plan.report.rounds.changed).toEqual([{ roundNumber: 1, pairingsChanged: false, resultsChanged: 2 }]);
    expect(plan.report.counts.roundsChanged).toBe(1);
  });

  it("a round deleted in SwissChess: removed here, and the arbiter is asked (file behind)", () => {
    const g1 = { games: [{ w: "Anders" as const, b: "Berger" as const, r: "1-0" as const }, { w: "Conrad", b: "Decker", r: "½" as const }] };
    const g2 = { games: [{ w: "Berger", b: "Conrad", r: "1-0" as const }, { w: "Decker", b: "Anders", r: "0-1" as const }] };
    const before = parseIncoming(buildIndividual({ players: P, rounds: [g1, g2], planned: 3 }));
    const now = parseIncoming(buildIndividual({ players: P, rounds: [g1], planned: 3 }));
    const plan = planSwtOverwrite(createdState(before), now);
    if (!plan.ok) throw new Error("refused");
    expect(plan.report.rounds.removed).toEqual([2]);
    expect(plan.confirmations.map((c) => c.code)).toContain("SWT_OVERWRITE_FILE_BEHIND");
  });

  it("a result removed in the file (back to open): the round changes and the file is behind", () => {
    const now = parseIncoming(buildIndividual({ players: P, rounds: [{ games: [{ w: "Anders", b: "Berger", r: "open" }, { w: "Conrad", b: "Decker", r: "½" }] }] }));
    const before = parseIncoming(buildIndividual({ players: P, rounds: [{ games: [{ w: "Anders", b: "Berger", r: "1-0" }, { w: "Conrad", b: "Decker", r: "½" }] }] }));
    const plan = planSwtOverwrite(createdState(before), now);
    if (!plan.ok) throw new Error("refused");
    expect(plan.confirmations.map((c) => c.code)).toContain("SWT_OVERWRITE_FILE_BEHIND");
  });
});

// ─────────────────────────────────────────────────────────── overwrite refusal explanations

describe("renderOverwriteRefusal", () => {
  const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}${JSON.stringify(params)}` : key);
  const label = (type: string) => `<${type}>`;

  it("a field parameter is translated, the rows say file / here with their numbers", () => {
    const r: OverwriteRefusal = {
      code: "SWT_OVERWRITE_AMBIGUOUS",
      variant: "duplicateIdInFile",
      params: { field: "fideId", value: "5", names: "A / B" },
      rows: [
        { side: "file", name: "A", pairingNumber: 1 },
        { side: "here", name: "B", startingRank: 4 },
        { side: "here", name: "C" },
      ],
    };
    const out = renderOverwriteRefusal(r, t, label);
    expect(out.detail).toBe('overwrite.variant.duplicateIdInFile{"field":"field.fideId","value":"5","names":"A / B"}');
    expect(out.rows).toEqual(['overwrite.rowFile{"name":"A","number":1}', 'overwrite.rowHere{"name":"B","number":4}', 'overwrite.rowHere{"name":"C","number":"?"}']);
  });

  it("type parameters are shown with the type label", () => {
    const r: OverwriteRefusal = { code: "SWT_OVERWRITE_KIND_MISMATCH", variant: "swissIntoRoundRobin", params: { type: "ROUND_ROBIN", fileType: "SWISS" } };
    expect(renderOverwriteRefusal(r, t, label).detail).toBe('overwrite.variant.swissIntoRoundRobin{"type":"<ROUND_ROBIN>","fileType":"<SWISS>"}');
  });

  it.each([
    ["duplicateIdHere", "SWT_OVERWRITE_AMBIGUOUS_HERE"],
    ["oneFileRowManyHere", "SWT_OVERWRITE_AMBIGUOUS_TWICE_HERE"],
    ["manyFileRowsOneHere", "SWT_OVERWRITE_AMBIGUOUS_TWICE_IN_FILE"],
    ["duplicateTeamInFile", "SWT_OVERWRITE_AMBIGUOUS_TEAM"],
    ["duplicateTeamHere", "SWT_OVERWRITE_AMBIGUOUS_TEAM"],
    ["duplicateIdInFile", "SWT_OVERWRITE_AMBIGUOUS"],
  ])("variant %s → what to do %s", (variant, key) => {
    const out = renderOverwriteRefusal({ code: "SWT_OVERWRITE_AMBIGUOUS", variant, params: {} }, t, label);
    expect(out.whatToDo.startsWith(`overwrite.whatToDo.${key}{`)).toBe(true);
  });

  it("without a field parameter the what-to-do names the birth date", () => {
    const out = renderOverwriteRefusal({ code: "SWT_OVERWRITE_AMBIGUOUS", variant: "oneFileRowManyHere", params: { name: "A", count: 2 } }, t, label);
    expect(out.whatToDo).toContain('"field":"field.birthDate"');
  });

  it.each([
    ["SWT_OVERWRITE_EMPTY", "noPlayers", ["openPlayers"]],
    ["SWT_OVERWRITE_AMBIGUOUS", "duplicateIdHere", ["openPlayers", "importSwtAsNewTournament"]],
    ["SWT_OVERWRITE_AMBIGUOUS", "duplicateTeamHere", ["openPlayers", "importSwtAsNewTournament"]],
    ["SWT_OVERWRITE_AMBIGUOUS", "oneFileRowManyHere", ["openPlayers", "importSwtAsNewTournament"]],
    ["SWT_OVERWRITE_AMBIGUOUS", "manyFileRowsOneHere", ["importSwtAsNewTournament"]],
    ["SWT_OVERWRITE_KIND_MISMATCH", "boardCount", ["importSwtAsNewTournament"]],
    ["SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT", "feed", ["importSwtAsNewTournament"]],
  ] as const)("%s / %s offers %j", (code, variant, workarounds) => {
    expect(overwriteRefusalWorkarounds({ code, variant, params: {} })).toEqual(workarounds);
  });
});

// ─────────────────────────────────────────────────────────── content hash

describe("sha256 / sha256Bytes — the content hash of an upload", () => {
  it("the empty string has the well-known digest", () => {
    expect(sha256("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("'abc' has the FIPS 180-2 test digest", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("the text and its UTF-8 bytes hash alike", () => {
    expect(sha256Bytes(new TextEncoder().encode("Müller"))).toBe(sha256("Müller"));
  });

  it("a Windows-1252 file and its UTF-8 twin are different contents", () => {
    expect(sha256Bytes(Uint8Array.from([0x4d, 0xfc]))).not.toBe(sha256("Mü"));
  });

  it("CRLF and LF files are different contents (a re-sync with changed line endings is a change)", () => {
    expect(sha256("a\r\nb")).not.toBe(sha256("a\nb"));
  });
});

// ─────────────────────────────────────────────────────────── persist: pure parts

describe("importPlayerData", () => {
  it("a TRF player: the optional columns are left to their defaults", () => {
    const d = importPlayerData(inc(4, "A", { birthDate: "1990-05-17", ratingInternational: 2100 }));
    expect(d).toEqual({
      name: "A",
      ratingNational: 0,
      ratingInternational: 2100,
      fideId: undefined,
      federation: undefined,
      sex: undefined,
      title: undefined,
      birthDate: new Date("1990-05-17T00:00:00.000Z"),
      startingRank: 4,
    });
  });

  it("an SWT player: club, national id, PKZ and the withdrawn flag are written", () => {
    const d = importPlayerData(inc(1, "A", { club: "SK", nationalId: "C0101-17", pkz: "123", active: false }));
    expect(d).toMatchObject({ club: "SK", nationalId: "C0101-17", pkz: "123", active: false });
  });

  it("no birth date → null, not an invalid date", () => {
    expect(importPlayerData(inc(1, "A")).birthDate).toBeNull();
  });

  it("club number 0 is written (only undefined is left out)", () => {
    expect(importPlayerData(inc(1, "A", { clubNumber: 0 } as Partial<TrfImportPlayer>))).toHaveProperty("clubNumber", 0);
  });
});

describe("validateImportTournament — a malformed federation never blocks an import", () => {
  const t = (federation?: string) => validateImportTournament({ ...tournamentDefaults, name: "Cup", type: "SWISS", rounds: 5, federation });

  it.each([
    ["GER", "GER"],
    ["ger", "GER"],
    [" FRA ", "FRA"],
    ["DE", undefined],
    ["GERM", undefined],
    ["G3R", undefined],
    ["", undefined],
  ])("%j → %j", (federation, expected) => {
    expect(t(federation).federation).toBe(expected);
  });
});

describe("importedTeamRoundStatus", () => {
  const b = (result: GameResult, black: number | null = 2) => ({ boardNumber: 1, whitePairingNumber: 1, blackPairingNumber: black, result, whiteIsHome: true });
  const round = (...boards: ReturnType<typeof b>[]): TeamImportRound => ({ roundNumber: 1, status: RoundStatus.PAIRED, matches: [{ homeTeam: 1, awayTeam: 2, boards }] });

  it("every board decided → COMPLETED", () => {
    expect(importedTeamRoundStatus(round(b(GameResult.WHITE_WIN), b(GameResult.DRAW)))).toBe("COMPLETED");
  });

  it("some boards decided → IN_PROGRESS", () => {
    expect(importedTeamRoundStatus(round(b(GameResult.WHITE_WIN), b(GameResult.NOT_PLAYED)))).toBe("IN_PROGRESS");
  });

  it("no board decided → PAIRED", () => {
    expect(importedTeamRoundStatus(round(b(GameResult.NOT_PLAYED), b(GameResult.NOT_PLAYED)))).toBe("PAIRED");
  });

  it("a board the other team did not staff (no black) does not count as an entered result", () => {
    expect(importedTeamRoundStatus(round(b(GameResult.WHITE_WIN_FORFEIT, null), b(GameResult.NOT_PLAYED)))).toBe("PAIRED");
  });

  it("a round of team byes only is complete (nothing to enter)", () => {
    expect(importedTeamRoundStatus(round(b(GameResult.BYE, null), b(GameResult.BYE, null)))).toBe("COMPLETED");
  });
});
