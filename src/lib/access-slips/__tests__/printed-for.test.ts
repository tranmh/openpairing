/** Finding 87c: which address each player's newest slip was printed for, from the issue audit entries. */
import { describe, expect, it } from "vitest";
import { printedForFromAudit } from "../store";

const entry = (playerIds: unknown, linkBase?: unknown) => ({ payload: { meta: { playerIds, ...(linkBase === undefined ? {} : { linkBase }) } } });

describe("printedForFromAudit (entries newest first)", () => {
  it("the newest issue of a player wins", () => {
    const m = printedForFromAudit([entry(["a"], "http://10.0.0.5:3001"), entry(["a", "b"], "http://10.0.0.5:3000")]);
    expect(m).toEqual(new Map([["a", "http://10.0.0.5:3001"], ["b", "http://10.0.0.5:3000"]]));
  });

  it("an issue recorded before the base was stored: unknown — an older entry does not answer for it", () => {
    const m = printedForFromAudit([entry(["a"]), entry(["a", "b"], "http://10.0.0.5:3000")]);
    expect(m.has("a")).toBe(false);
    expect(m.get("b")).toBe("http://10.0.0.5:3000");
  });

  it("malformed payloads are skipped", () => {
    expect(printedForFromAudit([{ payload: null }, { payload: { meta: { playerIds: "a" } } }, entry([1, "c"], "http://x:1")])).toEqual(new Map([["c", "http://x:1"]]));
  });
});
