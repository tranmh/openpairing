import { describe, it, expect } from "vitest";
import { buildAddedKeys } from "../player-added-keys";

/**
 * `addedKeys` greys out rating-list rows for humans that are already in the
 * tournament ("Already added"), hiding their Select button.
 *
 * That is correct while *adding* a player, but wrong while *editing* one:
 * the player being edited is themselves in the tournament, so their own
 * correct rating-list match would be greyed out and could never be picked to
 * link/refresh their IDs. The edited player must be excluded from the set.
 */

const PLAYERS = [
  { id: "p1", fideId: "24680", nationalId: "C0327-101" },
  { id: "p2", fideId: "13579", nationalId: null },
  { id: "p3", fideId: null, nationalId: "C0327-303" },
  { id: "p4", fideId: null, nationalId: null },
];

describe("buildAddedKeys", () => {
  it("collects both key flavours for every player when nothing is excluded", () => {
    expect(buildAddedKeys(PLAYERS)).toEqual(
      new Set([
        "fide:24680",
        "nat:C0327-101",
        "fide:13579",
        "nat:C0327-303",
      ]),
    );
  });

  it("skips players with no identifiers at all", () => {
    expect(buildAddedKeys([{ id: "p4", fideId: null, nationalId: null }]).size).toBe(0);
  });

  it("excludes the edited player's OWN keys so their own match stays selectable", () => {
    const keys = buildAddedKeys(PLAYERS, "p1");
    expect(keys.has("fide:24680")).toBe(false);
    expect(keys.has("nat:C0327-101")).toBe(false);
    // Everyone else is still marked as already added.
    expect(keys.has("fide:13579")).toBe(true);
    expect(keys.has("nat:C0327-303")).toBe(true);
  });

  it("keeps a duplicate key that another player also carries", () => {
    // Two roster rows sharing an id is a data error, but the *other* row must
    // still block the pick — excluding by id, not by key value.
    const keys = buildAddedKeys(
      [
        { id: "p1", fideId: "24680", nationalId: null },
        { id: "p2", fideId: "24680", nationalId: null },
      ],
      "p1",
    );
    expect(keys.has("fide:24680")).toBe(true);
  });

  it("is a no-op exclusion when the id is null/undefined (add mode)", () => {
    expect(buildAddedKeys(PLAYERS, null)).toEqual(buildAddedKeys(PLAYERS));
    expect(buildAddedKeys(PLAYERS, undefined)).toEqual(buildAddedKeys(PLAYERS));
  });

  it("ignores empty-string identifiers", () => {
    expect(buildAddedKeys([{ id: "p1", fideId: "", nationalId: "" }]).size).toBe(0);
  });
});
