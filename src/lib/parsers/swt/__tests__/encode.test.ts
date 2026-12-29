import { encodeCp1252, put, putI16, putI32, putU16, writeText, writeTextLossy } from "../encode";
import { readText, u16 } from "../decode";

describe("encode", () => {
  it("writes little-endian integers, signed ones as two's complement", () => {
    const buf = new Uint8Array(8);
    putU16(buf, 0, 0x1234);
    putI16(buf, 2, -2);
    putI32(buf, 4, -1);
    expect([...buf]).toEqual([0x34, 0x12, 0xfe, 0xff, 0xff, 0xff, 0xff, 0xff]);
    putI32(buf, 4, 0x01020304);
    expect([...buf.subarray(4)]).toEqual([4, 3, 2, 1]);
    expect(u16(buf, 0)).toBe(0x1234);
  });

  it("writes cp1252 text, umlauts included, and refuses what cp1252 lacks", () => {
    const buf = new Uint8Array(10);
    put(buf, 0, "Müß");
    expect([...buf.subarray(0, 3)]).toEqual([0x4d, 0xfc, 0xdf]);
    expect(() => put(buf, 0, "ł")).toThrow(/cp1252/);
  });

  it("strict slot writes clear the whole slot and need room for the NUL", () => {
    const buf = new Uint8Array(8).fill(0x41);
    writeText(buf, 0, 6, "ab");
    expect([...buf]).toEqual([0x61, 0x62, 0, 0, 0, 0, 0x41, 0x41]);
    expect(() => writeText(buf, 0, 3, "abc")).toThrow(/does not fit/);
  });

  it("folds characters outside cp1252 and reports it", () => {
    // Ł folds to L (table), ó is cp1252 (0xf3), ź folds to z (NFD).
    expect(encodeCp1252("Łódź")).toEqual({ bytes: [0x4c, 0xf3, 0x64, 0x7a], folded: true });
    // ó is cp1252 (0xf3) and stays; ź folds to z.
    expect(encodeCp1252("óź").bytes).toEqual([0xf3, 0x7a]);
    expect(encodeCp1252("Müller")).toMatchObject({ folded: false });
    expect(encodeCp1252("漢").bytes).toEqual([0x3f]);
  });

  it("lossy slot writes truncate at the slot and report both changes", () => {
    const buf = new Uint8Array(6).fill(0x41);
    expect(writeTextLossy(buf, 0, 4, "abcdef")).toEqual({ folded: false, truncated: true });
    expect(readText(buf, 0, 4)).toBe("abc");
    expect(buf[3]).toBe(0);
    expect(writeTextLossy(buf, 0, 4, "č")).toEqual({ folded: true, truncated: false });
    expect(readText(buf, 0, 4)).toBe("c");
  });
});
