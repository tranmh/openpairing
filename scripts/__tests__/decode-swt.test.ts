import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { OFF, decodeSwt, expectedSize, extractRounds } from "@/lib/parsers/swt";
import { ENTRIES, craft, put } from "@/lib/parsers/swt/__tests__/craft";
import {
  Pseudonymizer,
  buildExpectation,
  buildSwtExpectation,
  buildTournament,
  checkConsistency,
  checkScrubbed,
  residueTokens,
  scrubSwt,
  writeText,
  privacyHits,
  sensitiveTokens,
  wamGroupNumber,
  printableRuns,
  sparseRuns,
  unallowedRuns,
} from "../decode-swt";
import { expandSparse } from "@/lib/export/swt-templates/sparse";

describe("decodeSwt", () => {
  it("checks the size formula", () => {
    expect(expectedSize(4, 3)).toBe(13384 + 4 * 3 * 19 + 4 * 655);
    const buf = craft(ENTRIES, 3);
    expect(() => decodeSwt(buf.subarray(0, buf.length - 1))).toThrow(/size/);
  });

  it("reads header, records and cards", () => {
    const f = decodeSwt(craft(ENTRIES, 3));
    expect(f).toMatchObject({ rounds: 3, roundsPaired: 3, roundRobin: false, timeControl: "20 min" });
    expect(f.entries).toHaveLength(4);
    expect(f.entries[0]).toMatchObject({
      number: 1,
      dwz: 1500,
      elo: 1550,
      birthYear: 2014,
      sex: "W",
      withdrawn: false,
      category: "Kl 3/4",
      fideId: "999000111",
      dsbId: "99900011",
    });
    expect(f.entries[0].cards[1]).toEqual({ colour: 4, opponent: 3, result: 3, board: 1, noGame: true });
    // A withdrawn entry: '*' at the attribute start, 'X' two bytes on, the sex letter moved.
    expect(f.entries[2]).toMatchObject({ withdrawn: true, sex: "W", dwz: null });
    expect(decodeSwt(craft(ENTRIES, 3, true)).roundRobin).toBe(true);
  });
});

describe("extractRounds", () => {
  it("maps colour, result, forfeit and bye codes", () => {
    const rounds = extractRounds(decodeSwt(craft(ENTRIES, 3)));
    expect(rounds[0]).toEqual({
      number: 1,
      status: "COMPLETED",
      games: [{ board: 1, white: 1, black: 2, result: "WHITE_WIN" }],
      byes: [{ entry: 3, result: "BYE" }],
      absent: [],
    });
    expect(rounds[1].games).toEqual([{ board: 1, white: 3, black: 1, result: "BLACK_WIN_FORFEIT" }]);
    expect(rounds[1].byes).toEqual([{ entry: 2, result: "BYE" }]);
    expect(rounds[2]).toEqual({
      number: 3,
      status: "COMPLETED",
      games: [{ board: 1, white: 2, black: 1, result: "DRAW" }],
      byes: [],
      absent: [3],
    });
  });

  it("refuses cards that do not mirror each other", () => {
    const broken = structuredClone(ENTRIES);
    broken[1].cards[0] = { colour: 3, opponent: 1, result: 3, board: 1 };
    expect(() => extractRounds(decodeSwt(craft(broken, 3)))).toThrow(/mirror/);
    const sameColour = structuredClone(ENTRIES);
    sameColour[1].cards[0] = { colour: 1, opponent: 1, result: 1, board: 1 };
    expect(() => extractRounds(decodeSwt(craft(sameColour, 3)))).toThrow(/same colour/);
  });
});

describe("Pseudonymizer", () => {
  it("gives the same person the same pseudonym across files, by name and birth year", () => {
    const p = new Pseudonymizer();
    const a = p.person({ name: "Testone,Anna", birthYear: 2014 });
    const b = p.person({ name: "Testtwo,Bernd", birthYear: 2015 });
    expect(a).toEqual({ label: "A001", personKey: "P001" });
    expect(b).toEqual({ label: "A002", personKey: "P002" });
    expect(p.person({ name: "testone, anna ", birthYear: 2014 })).toEqual(a);
    expect(p.person({ name: "Testone,Anna", birthYear: 2013 }).label).toBe("A003");
    expect(p.club("Crafted Chess Club")).toBe("Club 01");
    expect(p.club("Other Crafted Club")).toBe("Club 02");
    expect(p.club(" crafted chess club")).toBe("Club 01");
    expect(p.club("")).toBeNull();
  });
});

describe("fixture build", () => {
  it("drops the bye dummy and ids, keeps ratings, and derives the expectation", () => {
    const pseudo = new Pseudonymizer();
    const t = buildTournament(
      { id: "ssgt-kl3-7", name: "Crafted", date: "2026-06-14" },
      [{ file: decodeSwt(craft(ENTRIES, 3)) }],
      pseudo,
    );
    expect(t.type).toBe("SWISS");
    expect(t.players.map((p) => p.key)).toEqual(["A001", "A002", "A003"]);
    expect(t.players[0]).toEqual({
      key: "A001",
      personKey: "P001",
      name: "Player A001",
      firstName: "Player",
      lastName: "A001",
      startingRank: 1,
      dwz: 1500,
      elo: 1550,
      club: "Club 01",
      federation: null,
      birthYear: 2014,
      sex: "W",
      category: "Kl 3/4",
    });
    expect(t.players[2].withdrawnAfterRound).toBe(2);
    expect(JSON.stringify(t)).not.toMatch(/999000111|99900011|Testone|Crafted Chess/);

    const exp = buildExpectation(t);
    expect(exp).toMatchObject({
      playerCount: 3,
      activeAtEnd: 2,
      games: 3,
      totalPoints: 5,
      scores: { A001: 2.5, A002: 1.5, A003: 1 },
      withdrawals: [{ player: "A003", afterRound: 2 }],
      byesPerRound: { "1": ["A003"], "2": ["A002"] },
      forfeits: [{ round: 2, white: "A003", black: "A001", result: "BLACK_WIN_FORFEIT" }],
    });
    expect(() => checkConsistency(t, exp)).not.toThrow();
  });

  it("finds real tokens in an output directory without naming them", () => {
    const tokens = sensitiveTokens([decodeSwt(craft(ENTRIES, 3))]);
    expect(tokens).toEqual(expect.arrayContaining(["Testone", "Anna", "Crafted Chess Club", "999000111"]));
    expect(tokens).not.toContain("spielfrei");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "decode-swt-"));
    try {
      fs.writeFileSync(path.join(dir, "clean.json"), '{"name":"Player A001"}');
      expect(privacyHits(dir, tokens)).toBe(0);
      fs.writeFileSync(path.join(dir, "leak.json"), '{"name":"testone"}');
      expect(privacyHits(dir, tokens)).toBe(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads the WAM group number from the file name", () => {
    expect(wamGroupNumber("WAM-Altbach-2026-Gr7.SWT")).toBe(7);
    expect(wamGroupNumber("WAM-Altbach-2026-Gr13 2.SWT")).toBe(13);
    expect(wamGroupNumber("20260614_WJPT_U08_Altbach.SWT")).toBeNull();
  });
});

describe("scrubbed .SWT binaries", () => {
  const HEADER = {
    title: "Crafted Title",
    place: "Craftville",
    chiefArbiter: "Arbitrina Craftmann",
    startDate: "14.06.2026",
    timeControl: "alle/0,5",
    timeControlExtra: "plus 30 Sekunden",
    federation: "GER",
  };
  const ENTRIES_WITH_IDS = ENTRIES.map((e, i) =>
    i === 0 ? { ...e, zps: "C0999", memberNumber: "1004", federation: "GER" } : e,
  );

  it("keeps the decoded fields, pseudonymizes the personal ones, zeroes the rest", () => {
    const src = craft(ENTRIES_WITH_IDS, 3, HEADER);
    // Residues an older text left after a NUL, and bytes the decoder never reads.
    put(src, OFF.header.chiefArbiter.at + 25, "Residuename");
    put(src, OFF.header.title.at + 40, "Oldtitle");
    put(src, 2000, "Streetaddress 12");
    const recordsStart = src.length - 4 * 655;
    put(src, recordsStart + 14, "Leftoverfirstname");
    put(src, recordsStart + 400, "0711123456");
    const file = decodeSwt(src);
    const out = scrubSwt(src, file, new Pseudonymizer(), { title: "Fixture x", shortTitle: "x" });

    expect(out).toHaveLength(src.length);
    const scrubbed = decodeSwt(out);
    expect(() => checkScrubbed(file, scrubbed)).not.toThrow();
    expect(scrubbed.header).toMatchObject({
      title: "Fixture x",
      shortTitle: "x",
      place: "Venue",
      chiefArbiter: "Arbiter One",
      deputyArbiter: "",
      startDate: "14.06.2026",
      timeControlBase: "alle/0,5",
      timeControlExtra: "plus 30 Sekunden",
    });
    expect(scrubbed.entries.map((e) => e.name)).toEqual(["A001,Player", "A002,Player", "A003,Player", "spielfrei"]);
    expect(scrubbed.entries[0]).toMatchObject({
      club: "Club 01",
      fideId: "99000001",
      dsbId: "19900001",
      zps: "Z0001",
      memberNumber: "1",
      dwz: 1500,
      elo: 1550,
      birthYear: 2014,
      sex: "W",
      category: "Kl 3/4",
    });
    expect(scrubbed.entries[2]).toMatchObject({ withdrawn: true, sex: "W", fideId: "", dsbId: "" });

    const text = new TextDecoder("windows-1252").decode(out);
    for (const leak of ["Testone", "Crafted", "999000111", "C0999", "Craftville", "Arbitrina", "Residuename", "Oldtitle", "Streetaddress", "Leftoverfirstname", "0711123456"]) {
      expect(text).not.toContain(leak);
    }
    expect(residueTokens(src, file, [])).toEqual(
      expect.arrayContaining(["Residuename", "Oldtitle", "Streetaddress", "Leftoverfirstname"]),
    );
    expect(sensitiveTokens([file])).toEqual(expect.arrayContaining(["Arbitrina", "Craftmann", "Craftville"]));
  });

  it("a scrubbed file that decodes differently is refused", () => {
    const src = craft(ENTRIES, 3, HEADER);
    const file = decodeSwt(src);
    const out = scrubSwt(src, file, new Pseudonymizer(), { title: "t", shortTitle: "t" });
    out[recordOffset(src.length, 0) + OFF.record.dwz] = "9".charCodeAt(0);
    expect(() => checkScrubbed(file, decodeSwt(out))).toThrow(/does not decode like its source/);
  });

  it("refuses an unexpected byte in the attribute slot", () => {
    const src = craft(ENTRIES, 3, HEADER);
    put(src, recordOffset(src.length, 1) + OFF.record.attributes + 5, "Q");
    expect(() => scrubSwt(src, decodeSwt(src), new Pseudonymizer(), { title: "t", shortTitle: "t" })).toThrow(
      /attribute byte/,
    );
  });

  it("writeText pads with NUL and refuses an overflow", () => {
    const buf = new Uint8Array(8).fill(0x41);
    writeText(buf, 0, 6, "Šx");
    expect([...buf]).toEqual([0x8a, 0x78, 0, 0, 0, 0, 0x41, 0x41]);
    expect(() => writeText(buf, 0, 3, "abc")).toThrow(/does not fit/);
  });

  it("the expectation of a scrubbed file and the binary privacy search", () => {
    const src = craft(ENTRIES, 3, HEADER);
    const file = decodeSwt(src);
    const out = scrubSwt(src, file, new Pseudonymizer(), { title: "t", shortTitle: "t" });
    expect(buildSwtExpectation(out, "ssgt-kl3-7")).toMatchObject({
      players: 3,
      type: "SWISS",
      status: "COMPLETED",
      scores: { A001: 2.5, A002: 1.5, A003: 1 },
      byes: { "1": [{ player: "A003", result: "BYE" }], "2": [{ player: "A002", result: "BYE" }] },
      forfeits: [{ round: 2, white: "A003", black: "A001", result: "BLACK_WIN_FORFEIT" }],
      withdrawn: ["A003"],
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "decode-swt-bin-"));
    try {
      fs.writeFileSync(path.join(dir, "clean.swt"), out);
      expect(privacyHits(dir, sensitiveTokens([file]))).toBe(0);
      fs.writeFileSync(path.join(dir, "leak.SWT"), src);
      expect(privacyHits(dir, ["Testone", "Craftville"])).toBe(2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

function recordOffset(size: number, i: number): number {
  return size - 4 * 655 + i * 655;
}

describe("--templates helpers", () => {
  it("finds printable runs of 3+ characters and checks them against the allowlist", () => {
    const bytes = new Uint8Array(500);
    bytes.set([0x41, 0x42], 10); // 2 chars: no run
    bytes.set([...Buffer.from("Arial")], 184);
    bytes.set([...Buffer.from("Secret")], 300);
    expect(printableRuns(bytes)).toEqual([
      { at: 184, text: "Arial" },
      { at: 300, text: "Secret" },
    ]);
    // "Arial" @184 is allowlisted for the headers, "Secret" is not.
    expect(unallowedRuns("individualHeader", bytes)).toEqual([{ at: 300, text: "Secret" }]);
    expect(unallowedRuns("teamRecord", bytes)).toHaveLength(2);
  });

  it("sparse runs expand back to the same bytes", () => {
    const bytes = new Uint8Array(100);
    bytes.set([1, 2, 0, 0, 3], 5);
    bytes[90] = 0xff;
    const runs = sparseRuns(bytes);
    expect(runs).toEqual([
      [5, "0102000003"],
      [90, "ff"],
    ]);
    expect([...expandSparse({ size: 100, runs })]).toEqual([...bytes]);
  });
});
