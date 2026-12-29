/** Finding 87c: the slips printed for an address this server no longer answers on. */
import { describe, expect, it } from "vitest";
import { shortBase, slipsForAnotherAddress } from "../access-slips-logic";

const p = (id: string, printedFor: string | null, valid = true) => ({ id, slipExpiresAt: valid ? "2026-12-31T00:00:00.000Z" : null, printedFor });
const NOW = "http://192.168.1.5:3001";

describe("slipsForAnotherAddress", () => {
  it("valid slips printed for another address", () => {
    const players = [p("a", "http://192.168.1.5:3000"), p("b", NOW), p("c", null), p("d", "http://192.168.1.5:3000", false)];
    expect(slipsForAnotherAddress(players, { reachable: true, base: NOW }).map((x) => x.id)).toEqual(["a"]);
  });

  it("nothing while the server is not reachable from other devices, or its address is unknown", () => {
    const players = [p("a", "http://192.168.1.5:3000")];
    expect(slipsForAnotherAddress(players, { reachable: false, reason: "lanOff" })).toEqual([]);
    expect(slipsForAnotherAddress(players, { reachable: true })).toEqual([]);
  });
});

it("shortBase", () => {
  expect(shortBase("http://192.168.1.5:3000")).toBe("192.168.1.5:3000");
  expect(shortBase("https://example.org/")).toBe("example.org");
});
