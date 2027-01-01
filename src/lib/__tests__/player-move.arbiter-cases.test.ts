/**
 * Arbiter cases: moving players between tournaments of one event at any time
 * (docs/plans/arbiter-flexibility.md, Phase 4). The rules come from the module
 * doc of src/lib/player-move.ts and the identity rule of
 * src/lib/event/moved-out.ts (a userId alone is not one person: one account
 * manages several players).
 */
import { describe, expect, it } from "vitest";
import {
  COPIED_PLAYER_FIELDS,
  MOVABLE_PLAYER_SELECT,
  MOVE_REFUSAL_KEYS,
  assertMovable,
  buildCopiedPlayerData,
  buildMovedPlayerData,
  findReactivationCandidate,
  lateEntrySnapshot,
  moveGroupIssue,
  moveLinkedRowIds,
  openGameBlock,
  phaseBlock,
  phaseChangeBlockCode,
  planPlayerMove,
  reactivationsOf,
  type MovablePlayer,
  type MovePlan,
  type ReactivationCandidate,
} from "@/lib/player-move";
import type { TournamentType } from "@/generated/prisma/client";

const TYPES: TournamentType[] = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"];

const cand = (id: string, over: Partial<ReactivationCandidate> = {}): ReactivationCandidate => ({
  id,
  active: false,
  userId: null,
  fideId: null,
  nationalId: null,
  ...over,
});
const mover = (over: Partial<ReactivationCandidate> = {}) => ({
  userId: null,
  fideId: null,
  nationalId: null,
  ...over,
});

describe("findReactivationCandidate — one account, several players (regression)", () => {
  // A parent's account manages two children. Kid 1 is withdrawn from A (ill);
  // kid 2 entered B under the same account and is now moved to A. Kid 1's row
  // must NOT be reactivated for kid 2 — a re-point would even delete kid 2's row.
  it("a userId match with another name is not the person: no reactivation", () => {
    expect(
      findReactivationCandidate(mover({ userId: "parent", name: "Lena Huber" }), [
        cand("kid1", { userId: "parent", name: "Max Huber" }),
      ]),
    ).toBeNull();
  });

  it("the same account and the same name (case / spacing differ): the person comes back", () => {
    expect(
      findReactivationCandidate(mover({ userId: "u", name: "lena  huber " }), [cand("a", { userId: "u", name: "Lena Huber" })]),
    ).toBe("a");
  });

  it("two children withdrawn under one account: the one with the mover's name is found (no longer ambiguous)", () => {
    expect(
      findReactivationCandidate(mover({ userId: "parent", name: "Max Huber" }), [
        cand("k1", { userId: "parent", name: "Max Huber" }),
        cand("k2", { userId: "parent", name: "Lena Huber" }),
      ]),
    ).toBe("k1");
  });

  it("a userId match whose FIDE id differs is two people", () => {
    expect(
      findReactivationCandidate(mover({ userId: "u", fideId: "1001" }), [cand("a", { userId: "u", fideId: "2002" })]),
    ).toBeNull();
  });

  it("a FIDE-id match whose national id differs is two people", () => {
    expect(
      findReactivationCandidate(mover({ fideId: "1001", nationalId: "N1" }), [cand("a", { fideId: "1001", nationalId: "N2" })]),
    ).toBeNull();
  });

  it("a FIDE-id match whose account differs is two people", () => {
    expect(findReactivationCandidate(mover({ fideId: "1001", userId: "u1" }), [cand("a", { fideId: "1001", userId: "u2" })])).toBeNull();
  });

  it("a national-id match with another birth date is two people", () => {
    expect(
      findReactivationCandidate(mover({ nationalId: "N", birthDate: new Date("2010-01-01") }), [
        cand("a", { nationalId: "N", birthDate: new Date("2011-01-01") }),
      ]),
    ).toBeNull();
  });

  it("a FIDE-id match with the same birth date and another spelling of the name: the person (strong id, names may change)", () => {
    expect(
      findReactivationCandidate(mover({ fideId: "1001", name: "Müller, Jörg", birthDate: new Date("1980-05-05") }), [
        cand("a", { fideId: "1001", name: "Mueller, Joerg", birthDate: new Date("1980-05-05") }),
      ]),
    ).toBe("a");
  });

  it("a contradicting row does not make a key ambiguous: the other row on the same key is found", () => {
    expect(
      findReactivationCandidate(mover({ fideId: "1001", nationalId: "N1" }), [
        cand("other", { fideId: "1001", nationalId: "N2" }),
        cand("me", { fideId: "1001", nationalId: "N1" }),
      ]),
    ).toBe("me");
  });

  it("names unknown on one side (an older row): a userId match still counts", () => {
    expect(findReactivationCandidate(mover({ userId: "u", name: "Lena" }), [cand("a", { userId: "u" })])).toBe("a");
  });

  it("the recorded move link wins even when the names differ (a name corrected after the move)", () => {
    expect(
      findReactivationCandidate(mover({ userId: "u", name: "Lena Hubre" }), [cand("a", { userId: "u", name: "Lena Huber" })], ["a"]),
    ).toBe("a");
  });
});

describe("findReactivationCandidate — key precedence and edge cases", () => {
  it("userId is tried before the FIDE id: a userId hit wins over another row's FIDE hit", () => {
    expect(
      findReactivationCandidate(mover({ userId: "u", fideId: "F" }), [cand("byFide", { fideId: "F" }), cand("byUser", { userId: "u", fideId: "F" })]),
    ).toBe("byUser");
  });

  it("an ambiguous userId stops the search (no fallback to the FIDE id)", () => {
    expect(
      findReactivationCandidate(mover({ userId: "u", fideId: "F" }), [
        cand("a", { userId: "u" }),
        cand("b", { userId: "u" }),
        cand("c", { fideId: "F" }),
      ]),
    ).toBeNull();
  });

  it("no userId hit: the FIDE id is tried next", () => {
    expect(findReactivationCandidate(mover({ userId: "u", fideId: "F" }), [cand("c", { fideId: "F" })])).toBe("c");
  });

  it("ids are compared trimmed", () => {
    expect(findReactivationCandidate(mover({ fideId: " 4100018 " }), [cand("a", { fideId: "4100018" })])).toBe("a");
  });

  it("two linked rows (two recorded moves) are ambiguous → the identity keys decide", () => {
    expect(
      findReactivationCandidate(mover({ fideId: "F" }), [cand("a"), cand("b", { fideId: "F" })], ["a", "b"]),
    ).toBe("b");
  });

  it("a link to a row that is ACTIVE again is ignored", () => {
    expect(findReactivationCandidate(mover(), [cand("a", { active: true })], ["a"])).toBeNull();
  });

  it("a link to a row not among the candidates is ignored", () => {
    expect(findReactivationCandidate(mover(), [cand("a")], ["zzz"])).toBeNull();
  });

  it("no candidates at all: null", () => {
    expect(findReactivationCandidate(mover({ userId: "u" }), [])).toBeNull();
  });
});

describe("planPlayerMove — the four phases", () => {
  it.each([
    [false, false, "before-start", "repoint", false, []],
    [false, true, "target-started", "repoint", true, ["MOVE_DEST_STARTED"]],
    [true, false, "source-started", "withdraw-and-copy", false, ["MOVE_SOURCE_STARTED"]],
    [true, true, "both-started", "withdraw-and-copy", true, ["MOVE_SOURCE_STARTED"]],
  ] as const)("source %s / target %s → %s, %s, late entry %s, blocks %j", (s, d, phase, mode, late, blocks) => {
    expect(planPlayerMove({ sourceStarted: s, destStarted: d })).toEqual({
      phase,
      mode,
      lateEntryInTarget: late,
      blocks: [...blocks],
    });
  });

  it("a started source never re-points (its games must stay with A's row)", () => {
    for (const d of [false, true]) expect(planPlayerMove({ sourceStarted: true, destStarted: d }).mode).toBe("withdraw-and-copy");
  });
});

describe("phaseChangeBlockCode — a round paired while the move waited", () => {
  const P = {
    none: planPlayerMove({ sourceStarted: false, destStarted: false }),
    dest: planPlayerMove({ sourceStarted: false, destStarted: true }),
    src: planPlayerMove({ sourceStarted: true, destStarted: false }),
    both: planPlayerMove({ sourceStarted: true, destStarted: true }),
  };
  const all = Object.entries(P) as [string, MovePlan][];

  it.each(all)("unchanged phase %s: no block", (_n, plan) => {
    expect(phaseChangeBlockCode(plan, plan)).toBeUndefined();
  });

  it("every changed phase answers a block (the writes followed the wrong mode)", () => {
    for (const [, recheck] of all)
      for (const [, locked] of all) {
        if (recheck.phase === locked.phase) continue;
        expect(phaseChangeBlockCode(recheck, locked), `${locked.phase} → ${recheck.phase}`).toBeDefined();
      }
  });

  it.each([
    ["none", "dest", "MOVE_DEST_STARTED"],
    ["none", "src", "MOVE_SOURCE_STARTED"],
    ["none", "both", "MOVE_SOURCE_STARTED"],
    ["dest", "both", "MOVE_SOURCE_STARTED"],
    ["src", "both", "MOVE_SOURCE_STARTED"],
  ] as const)("locked %s, now %s → %s", (locked, now, code) => {
    expect(phaseChangeBlockCode(P[now], P[locked])).toBe(code);
  });
});

describe("assertMovable — corner cases", () => {
  const base = {
    source: { id: "A", eventId: "E" },
    destination: { id: "B", eventId: "E" },
    requestedPlayerIds: ["p1"],
    sourcePlayerIds: ["p1", "p2"],
  };

  it("an empty-string event counts as no event", () => {
    expect(assertMovable({ ...base, source: { id: "A", eventId: "" } })).toEqual({ ok: false, reason: "NO_EVENT" });
  });

  it("an empty source (no players) refuses any requested id", () => {
    expect(assertMovable({ ...base, sourcePlayerIds: [] })).toEqual({ ok: false, reason: "PLAYER_NOT_IN_SOURCE" });
  });

  it("started counts are informational: 99 started rounds on both sides are no refusal", () => {
    expect(
      assertMovable({
        ...base,
        source: { id: "A", eventId: "E", startedRoundCount: 99 },
        destination: { id: "B", eventId: "E", startedRoundCount: 99 },
      }),
    ).toEqual({ ok: true });
  });

  it("moving 500 players at once (the in-tournament maximum) is allowed", () => {
    const ids = [...Array(500)].map((_, i) => `p${i}`);
    expect(assertMovable({ ...base, requestedPlayerIds: ids, sourcePlayerIds: ids })).toEqual({ ok: true });
  });

  it("every refusal key is distinct", () => {
    expect(new Set(MOVE_REFUSAL_KEYS).size).toBe(MOVE_REFUSAL_KEYS.length);
  });
});

describe("the copied row (source started) — identity travels, structure does not", () => {
  const source: MovablePlayer = {
    name: "Øyvind Ærø-Ünal",
    email: null,
    title: null,
    ratingNational: 0,
    ratingInternational: 0,
    fideId: null,
    nationalId: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    clubNumber: null,
    klassenstufe: null,
    publicRemark: null,
    staffRemark: null,
    pkz: null,
    dwzIndex: null,
    kFactor: null,
    type: null,
    userId: null,
    preferredLocale: "de",
    profileConsent: "NONE",
    photoConsent: false,
    acceptedRulesVersion: null,
    acceptedPrivacyVersion: null,
    entryFeeStatus: "UNPAID",
    feeAmount: null,
    feeTier: null,
    feeMethod: null,
    feePaidAt: null,
    registeredBy: null,
  };

  it("an unrated late entrant into a started target: the snapshot is 0 / 0 (not null: taken now)", () => {
    const d = buildCopiedPlayerData(source, { destinationTournamentId: "B", startingRank: 0, destStarted: true });
    expect(d.ratingNationalAtStart).toBe(0);
    expect(d.ratingInternationalAtStart).toBe(0);
  });

  it("the registeredBy JSON column is left out when null (the column default applies)", () => {
    const d = buildCopiedPlayerData(source, { destinationTournamentId: "B", startingRank: 1, destStarted: false });
    expect("registeredBy" in d).toBe(false);
  });

  it("a registeredBy object is copied as is", () => {
    const reg = { by: "parent", at: "2026-01-01" };
    expect(
      buildCopiedPlayerData({ ...source, registeredBy: reg }, { destinationTournamentId: "B", startingRank: 1, destStarted: false })
        .registeredBy,
    ).toEqual(reg);
  });

  it("a field missing on the read (undefined) is written as null, never left undefined", () => {
    const partial = { ...source, club: undefined } as unknown as MovablePlayer;
    const d = buildCopiedPlayerData(partial, { destinationTournamentId: "B", startingRank: 1, destStarted: false });
    expect(d.club).toBeNull();
  });

  it("the copy is always active, even of a row read as withdrawn elsewhere", () => {
    expect(buildCopiedPlayerData(source, { destinationTournamentId: "B", startingRank: 3, destStarted: true }).active).toBe(true);
  });

  it("the unicode name is copied byte for byte", () => {
    expect(buildCopiedPlayerData(source, { destinationTournamentId: "B", startingRank: 3, destStarted: true }).name).toBe(
      "Øyvind Ærø-Ünal",
    );
  });

  it("the select reads exactly the copied fields", () => {
    expect(Object.keys(MOVABLE_PLAYER_SELECT).sort()).toEqual([...COPIED_PLAYER_FIELDS].sort());
  });

  it("no seeding / grouping / withdrawal / claim field is ever copied", () => {
    for (const f of ["startingRank", "group", "subgroupId", "koBracket", "rankCorrection", "pointsAdd", "claimCode", "withdrawnAt", "withdrawnReason", "id"]) {
      expect((COPIED_PLAYER_FIELDS as readonly string[]).includes(f), f).toBe(false);
    }
  });

  it("lateEntrySnapshot takes the live ratings as they are", () => {
    expect(lateEntrySnapshot({ ratingNational: 1850, ratingInternational: 0 })).toEqual({
      ratingNationalAtStart: 1850,
      ratingInternationalAtStart: 0,
    });
  });

  it("the re-pointed row never names a source structure, whatever the target type", () => {
    const d = buildMovedPlayerData({ destinationTournamentId: "B", startingRank: 7 });
    expect([d.group, d.subgroupId, d.koBracket, d.boardNumberPair, d.rankCorrection]).toEqual([null, null, null, null, null]);
  });
});

describe("moveGroupIssue — a group belongs to a WAM (F-A5), all seven types", () => {
  it.each(TYPES)("%s target", (type) => {
    const issue = moveGroupIssue("Gruppe A", type);
    if (type === "WAM") expect(issue).toBeNull();
    else expect(issue).toEqual({ path: ["group"], message: "group: the destination is not a WAM" });
  });

  it.each(TYPES)("%s target without a group: no issue", (type) => {
    expect(moveGroupIssue(undefined, type)).toBeNull();
  });

  it("an empty-string group into a round robin is still a stray value", () => {
    expect(moveGroupIssue("", "ROUND_ROBIN")).not.toBeNull();
  });
});

describe("moveLinkedRowIds — the move link of a returning player", () => {
  it("a malformed payload (null, string, no meta) is skipped, not a crash", () => {
    expect(moveLinkedRowIds([{ payload: null }, { payload: "x" }, { payload: {} }, { payload: { meta: null } }], "B", "a1")).toEqual([]);
  });

  it("a re-point audit (source = target, other tournament) does not link a row of B", () => {
    const a = { payload: { meta: { fromTournamentId: "A", moves: [{ sourcePlayerId: "a1", targetPlayerId: "a1" }] } } };
    expect(moveLinkedRowIds([a], "B", "a1")).toEqual([]);
  });

  it("several audits from B naming the mover: every source row is listed (the candidate rule then sees two)", () => {
    const au = (s: string) => ({ payload: { meta: { fromTournamentId: "B", moves: [{ sourcePlayerId: s, targetPlayerId: "a1" }] } } });
    expect(moveLinkedRowIds([au("b1"), au("b2")], "B", "a1")).toEqual(["b1", "b2"]);
  });
});

describe("reactivationsOf / phaseBlock / openGameBlock — what the arbiter reads", () => {
  it("reactivationsOf keeps the mover order and skips the movers with a new row", () => {
    expect(
      reactivationsOf(
        [
          { id: "m3", name: "C" },
          { id: "m1", name: "A" },
          { id: "m2", name: "B" },
        ],
        new Map([
          ["m2", "t2"],
          ["m3", "t3"],
        ]),
      ),
    ).toEqual([
      { sourcePlayerId: "m3", targetPlayerId: "t3", name: "C" },
      { sourcePlayerId: "m2", targetPlayerId: "t2", name: "B" },
    ]);
  });

  it("reactivationsOf with nothing to reactivate: empty", () => {
    expect(reactivationsOf([{ id: "m", name: "M" }], new Map())).toEqual([]);
  });

  it.each(["MOVE_SOURCE_STARTED", "MOVE_DEST_STARTED"] as const)("phaseBlock %s is the reason key in the blocks namespace", (code) => {
    const b = phaseBlock(code, { source: "A-Open", target: "B-Open" }, { returning: "", reactivations: [] });
    expect(b.error).toEqual({ ns: "blocks", key: `reason.${code}`, params: { source: "A-Open", target: "B-Open", returning: "" } });
    expect(b.extra).toEqual({ reactivations: [] });
  });

  it("openGameBlock names only the movers with an open game, in mover order", () => {
    const b = openGameBlock(
      { players: ["p3", "p1"], round: 4 },
      [
        { id: "p1", name: "Anna" },
        { id: "p2", name: "Bert" },
        { id: "p3", name: "Cem" },
      ],
      "A-Open",
    );
    expect(b.params).toEqual({ names: "Anna, Cem", round: 4, source: "A-Open" });
    expect(b.code).toBe("MOVE_OPEN_GAME");
  });
});
