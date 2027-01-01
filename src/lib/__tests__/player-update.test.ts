import { describe, expect, it } from "vitest";
import {
  PLAYER_AUDIT_FIELDS,
  atStartDeltaOf,
  atStartSyncFor,
  buildPlayerPatchData,
  deletePlayerWithGamesBlock,
  isManualRatingUpdate,
  isTitleChange,
  needsRatingTitleGate,
  playerPatchAudit,
  ratingDeltaOf,
} from "@/lib/player-update";

const live = (ratingNational: number, ratingInternational: number) => ({ ratingNational, ratingInternational });
const atStart = (ratingNationalAtStart: number | null, ratingInternationalAtStart: number | null) => ({
  ratingNationalAtStart,
  ratingInternationalAtStart,
});

describe("PLAYER_AUDIT_FIELDS", () => {
  it("selects the editable form fields, never the atStart snapshot or server columns", () => {
    expect(Object.keys(PLAYER_AUDIT_FIELDS)).toEqual([
      "name", "email", "title", "ratingNational", "ratingInternational", "fideId", "nationalId",
      "federation", "sex", "club", "clubNumber", "klassenstufe", "publicRemark", "staffRemark",
      "pkz", "dwzIndex", "kFactor", "group", "type", "pointsAdd", "boardNumberPair", "active", "birthDate",
    ]);
  });
});

describe("atStartSyncFor", () => {
  it.each([
    ["refreeze overwrites both", true, atStart(1500, 1600), live(1700, 1800), { ratingNationalAtStart: 1700, ratingInternationalAtStart: 1800 }],
    ["refreeze writes zeros too", true, atStart(1500, 1600), live(0, 0), { ratingNationalAtStart: 0, ratingInternationalAtStart: 0 }],
    ["frozen values stay", false, atStart(1500, 1600), live(1700, 1800), {}],
    ["unset values are initialized", undefined, atStart(null, 0), live(1700, 1800), { ratingNationalAtStart: 1700, ratingInternationalAtStart: 1800 }],
    ["an unrated live value initializes nothing", false, atStart(null, null), live(0, 1800), { ratingInternationalAtStart: 1800 }],
  ] as const)("%s", (_label, refreeze, existing, validated, expected) => {
    expect(atStartSyncFor(refreeze, existing, validated)).toEqual(expected);
  });
});

describe("ratingDeltaOf", () => {
  it.each([
    ["unchanged", live(1500, 1600), live(1500, 1600), {}],
    ["national only", live(1500, 1600), live(1550, 1600), { ratingNational: { old: 1500, new: 1550 } }],
    ["international only", live(1500, 1600), live(1500, 0), { ratingInternational: { old: 1600, new: 0 } }],
    [
      "both",
      live(0, 0),
      live(1200, 1300),
      { ratingNational: { old: 0, new: 1200 }, ratingInternational: { old: 0, new: 1300 } },
    ],
  ] as const)("%s", (_label, existing, validated, expected) => {
    expect(ratingDeltaOf(existing, validated)).toEqual(expected);
  });
});

describe("atStartDeltaOf", () => {
  it.each([
    ["no refreeze: never a delta", false, atStart(1500, 1600), live(1700, 1800), {}],
    ["refreeze, same values", true, atStart(1700, 1800), live(1700, 1800), {}],
    [
      "refreeze from null",
      true,
      atStart(null, 1800),
      live(1700, 1800),
      { ratingNationalAtStart: { old: null, new: 1700 } },
    ],
    [
      "refreeze both",
      true,
      atStart(1500, 1600),
      live(1700, 1800),
      {
        ratingNationalAtStart: { old: 1500, new: 1700 },
        ratingInternationalAtStart: { old: 1600, new: 1800 },
      },
    ],
  ] as const)("%s", (_label, refreeze, existing, validated, expected) => {
    expect(atStartDeltaOf(refreeze, existing, validated)).toEqual(expected);
  });
});

describe("isTitleChange", () => {
  it.each([
    [undefined, "GM", false], // not written
    ["GM", "GM", false],
    ["", null, false], // both "no title"
    [null, "", false],
    ["", "", false],
    ["IM", "GM", true],
    ["", "GM", true], // title removed
    ["FM", null, true],
  ] as const)("validated %j vs existing %j → %s", (validated, existing, expected) => {
    expect(isTitleChange(validated, existing)).toBe(expected);
  });
});

describe("needsRatingTitleGate / isManualRatingUpdate", () => {
  const rating = { ratingNational: { old: 1, new: 2 } };
  const atStartChange = { ratingNationalAtStart: { old: null, new: 2 } };
  it.each([
    // roundCount, titleChanged, ratingDelta, atStartDelta, gate, manual
    [0, true, rating, atStartChange, false, false],
    [1, false, {}, {}, false, false],
    [1, true, {}, {}, true, false],
    [1, false, rating, {}, true, true],
    [2, false, {}, atStartChange, true, true],
    [3, true, rating, atStartChange, true, true],
  ] as const)("rounds %i, title %s, rating %j, atStart %j → gate %s, manual %s", (roundCount, titleChanged, ratingDelta, atStartDelta, gate, manual) => {
    expect(needsRatingTitleGate(roundCount, { titleChanged, ratingDelta, atStartDelta })).toBe(gate);
    expect(isManualRatingUpdate(roundCount, ratingDelta, atStartDelta)).toBe(manual);
  });
});

describe("buildPlayerPatchData", () => {
  it.each([
    ["empty body", {}, {}],
    ["withdraw", { active: false }, { active: false }],
    ["reinstating clears the portal withdrawal", { active: true }, { active: true, withdrawnAt: null, withdrawnReason: null }],
    ["group", { group: "A" }, { group: "A" }],
    ["group unassigned", { group: null }, { group: null }],
    ["subgroup", { subgroupId: "sg1" }, { subgroupId: "sg1" }],
    ["subgroup unassigned", { subgroupId: null }, { subgroupId: null }],
    [
      "all at once",
      { active: true, group: "B", subgroupId: "sg2" },
      { active: true, withdrawnAt: null, withdrawnReason: null, group: "B", subgroupId: "sg2" },
    ],
  ] as const)("%s", (_label, body, expected) => {
    const data = buildPlayerPatchData(body);
    expect(data).toEqual(expected);
    // Absent fields are not written (Prisma: key absent = unchanged).
    expect(Object.keys(data)).toEqual(Object.keys(expected));
  });
});

describe("playerPatchAudit", () => {
  const before = { active: true, group: "A", subgroupId: null };
  it.each([
    ["nothing changes", { active: true }, before, []],
    ["withdraw", { active: false }, before, [{ kind: "status", type: "PLAYER_WITHDRAWN", active: false }]],
    [
      "reinstate",
      { active: true, withdrawnAt: null, withdrawnReason: null },
      { ...before, active: false },
      [{ kind: "status", type: "PLAYER_REINSTATED", active: true }],
    ],
    [
      // Both are written, so both are audited: the status entry first.
      "withdraw together with a group change",
      { active: false, group: "B", subgroupId: "sg" },
      before,
      [
        { kind: "status", type: "PLAYER_WITHDRAWN", active: false },
        { kind: "update", before: { group: "A", subgroupId: null }, after: { group: "B", subgroupId: "sg" } },
      ],
    ],
    [
      "group change",
      { group: "B" },
      before,
      [{ kind: "update", before: { group: "A", subgroupId: null }, after: { group: "B", subgroupId: null } }],
    ],
    [
      "subgroup change keeps the group",
      { subgroupId: "sg" },
      before,
      [{ kind: "update", before: { group: "A", subgroupId: null }, after: { group: "A", subgroupId: "sg" } }],
    ],
    [
      "unchanged active, changed group",
      { active: true, group: null },
      before,
      [{ kind: "update", before: { group: "A", subgroupId: null }, after: { group: null, subgroupId: null } }],
    ],
    ["same group, same subgroup", { group: "A", subgroupId: null }, before, []],
  ] as const)("%s", (_label, data, prior, expected) => {
    expect(playerPatchAudit({ ...data }, prior)).toEqual(expected);
  });
});

describe("deletePlayerWithGamesBlock", () => {
  const game = (roundNumber: number) => ({ round: { roundNumber } });
  const board = (roundNumber: number) => ({ teamPairing: { round: { roundNumber } } });
  it.each([
    ["no games: deletable", [], [], null],
    ["individual games", [game(3), game(1)], [], "1, 3"],
    ["board games", [], [board(2)], "2"],
    ["both, one round twice", [game(2)], [board(2), board(1)], "1, 2"],
  ] as const)("%s", (_label, games, boardGames, rounds) => {
    const block = deletePlayerWithGamesBlock({ name: "Anna", games, boardGames });
    if (rounds === null) {
      expect(block).toBeNull();
    } else {
      expect(block).toEqual({
        code: "DELETE_PLAYER_WITH_GAMES",
        error: { ns: "tournamentApi", key: "cannotDeletePlayerWithPairings" },
        params: { name: "Anna", rounds },
      });
    }
  });
});
