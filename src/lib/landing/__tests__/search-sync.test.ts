import { describe, it, expect } from "vitest";
import { reconcileSearchInput } from "../search-sync";

describe("reconcileSearchInput — the race that ate characters", () => {
  it("steady state (everyone agrees) → no-op", () => {
    expect(
      reconcileSearchInput({ local: "berlin", parent: "berlin", lastPushed: "berlin" }),
    ).toBeNull();
  });

  it("parent echoes our own push back (parent === lastPushed) → keep local typing intact", () => {
    // The bug: user typed "Ber", debounce fired with "Ber", parent
    // re-rendered. While the parent was re-rendering, user typed "l", so
    // local is "Berl". The naive code resets local to "Ber" (parent value)
    // and the "l" is lost.
    expect(
      reconcileSearchInput({ local: "Berl", parent: "Ber", lastPushed: "Ber" }),
    ).toBeNull();
  });

  it("external reset (parent diverges from lastPushed and from local) → adopt parent + re-anchor", () => {
    // User has typed "Berl" but the parent triggered a filter reset (e.g.
    // user clicked the Reset button), so parent is now "". We must clear
    // local to match.
    expect(
      reconcileSearchInput({ local: "Berl", parent: "", lastPushed: "Ber" }),
    ).toEqual({ local: "", lastPushed: "" });
  });

  it("external change that already matches local → re-anchor without disturbing local", () => {
    // E.g. URL gets set to a value that happens to match what the user
    // already has typed. No re-render of the input needed, but we should
    // update lastPushed so future echoes don't trigger an adopt.
    expect(
      reconcileSearchInput({ local: "Berlin", parent: "Berlin", lastPushed: "old" }),
    ).toEqual({ local: "Berlin", lastPushed: "Berlin" });
  });

  it("first push lands and parent catches up → no-op", () => {
    // User typed "B", debounce fired and pushed "B" up. Next render:
    // parent === lastPushed → no-op.
    expect(
      reconcileSearchInput({ local: "B", parent: "B", lastPushed: "B" }),
    ).toBeNull();
  });

  it("multiple-character typing race", () => {
    // Walk through a realistic Berlin-typing sequence to assert no state
    // change clobbers local.
    // After user types "B" and debounce fires, lastPushed = "B".
    // User keeps typing "Be", "Ber", "Berl", "Berli", "Berlin" — each typed
    // character only updates local; parent stays at "B" (debounce still
    // pending) so reconcile says "no-op".
    let lastPushed = "B";
    const parent = "B";
    for (const local of ["Be", "Ber", "Berl", "Berli", "Berlin"]) {
      const result = reconcileSearchInput({ local, parent, lastPushed });
      expect(result, `local="${local}" should not be reset`).toBeNull();
    }
    // When the next debounce fires and parent catches up to "Berlin",
    // lastPushed becomes "Berlin", and reconcile is a no-op.
    lastPushed = "Berlin";
    expect(
      reconcileSearchInput({ local: "Berlin", parent: "Berlin", lastPushed }),
    ).toBeNull();
  });
});
