/**
 * The arbiter imports the DSB DWZ list (spieler.csv + vereine.csv inside the
 * LV ZIP) and later refreshes the tournament's players from it. Every field
 * below is derived from the column layout documented in dwz-parser.ts:
 * 0 ID(pkz), 1 VKZ, 2 Mgl-Nr, 3 Status, 4 Spielername, 5 Geschlecht,
 * 6 Spielberechtigung, 7 Geburtsjahr, 8 Letzte-Auswertung, 9 DWZ, 10 Index,
 * 11 FIDE-Elo, 12 FIDE-Titel, 13 FIDE-ID, 14 FIDE-Land.
 */
import JSZip from "jszip";
import {
  parseSpieler,
  parseVereine,
  parseDwzZipStream,
  resolveSplitNameColumns,
  type DwzParsedEntry,
} from "../dwz-parser";

const HEADER =
  "ID,VKZ,Mgl-Nr,Status,Spielername,Geschlecht,Spielberechtigung,Geburtsjahr,Letzte-Auswertung,DWZ,Index,FIDE-Elo,FIDE-Titel,FIDE-ID,FIDE-Land";

interface Cols {
  id?: string; vkz?: string; mgl?: string; status?: string; name?: string; sex?: string;
  right?: string; year?: string; week?: string; dwz?: string; index?: string; elo?: string;
  title?: string; fideId?: string; land?: string;
}
function line(c: Cols): string {
  const v = {
    id: "10001", vkz: "C0317", mgl: "1014", status: "A", name: '"Muster,Max"', sex: "M",
    right: "D", year: "1980", week: "202601", dwz: "1650", index: "45", elo: "0",
    title: "", fideId: "0", land: "GER", ...c,
  };
  return [v.id, v.vkz, v.mgl, v.status, v.name, v.sex, v.right, v.year, v.week, v.dwz, v.index, v.elo, v.title, v.fideId, v.land].join(",");
}
function one(c: Cols, clubs = new Map<string, string>()): DwzParsedEntry {
  const { entries } = parseSpieler(`${HEADER}\n${line(c)}\n`, clubs);
  expect(entries).toHaveLength(1);
  return entries[0];
}

describe("parseSpieler — one row, field by field", () => {
  it("member number keeps its leading zeros (C0317-0012, the number on the DSB card)", () => {
    expect(one({ mgl: "0012" }).nationalId).toBe("C0317-0012");
  });

  it("member number 0 gives the -0 placeholder id (searched, never merged)", () => {
    expect(one({ mgl: "0" }).nationalId).toBe("C0317-0");
  });

  it("the pkz (column 0) is the person key, trimmed", () => {
    expect(one({ id: " 10077 " }).pkz).toBe("10077");
  });

  it("an empty pkz is null, not an empty string", () => {
    expect(one({ id: "" }).pkz).toBeNull();
  });

  it.each([
    ["1650", 1650],
    [" 1650 ", 1650],
    ["", 0],
    ["0", 0],
    ["abc", 0],
    ["2895", 2895],
  ])("DWZ %j → rating %i (0 = no DWZ yet)", (dwz, rating) => {
    expect(one({ dwz }).rating).toBe(rating);
  });

  it.each([
    ["45", 45],
    ["1", 1],
    ["", null],
    ["  ", null],
    ["x", null],
  ])("DWZ index %j → %j", (index, expected) => {
    expect(one({ index }).dwzIndex).toBe(expected);
  });

  it.each([
    ["1980", "1980"],
    ["2016", "2016"],
    ["0", null],
    ["0000", null],
    ["", null],
  ])("birth year %j → %j (unknown years never reach the player)", (year, expected) => {
    expect(one({ year }).birthDate).toBe(expected);
  });

  it.each([
    ["M", "M"],
    ["W", "F"],
    ["w", "F"],
    ["D", "D"],
    ["", null],
    ["X", null],
  ])("Geschlecht %j → sex %j", (sex, expected) => {
    expect(one({ sex }).sex).toBe(expected);
  });

  it.each([
    ["A", true],
    ["a", true],
    ["P", false],
    [" p ", false],
    ["", null],
    ["?", null],
  ])("Status %j → membershipActive %j", (status, expected) => {
    expect(one({ status }).membershipActive).toBe(expected);
  });

  it.each(["GM", "IM", "FM", "CM", "WGM", "WIM", "WFM", "WCM"])("FIDE title %s is carried over", (title) => {
    expect(one({ title }).title).toBe(title);
  });

  it("no FIDE title → null, not an empty string", () => {
    expect(one({ title: "" }).title).toBeNull();
  });

  it("FIDE id 0 is 'no FIDE id'; a real id is kept as a string", () => {
    expect(one({ fideId: "0" }).fideId).toBeNull();
    expect(one({ fideId: "" }).fideId).toBeNull();
    expect(one({ fideId: "24600005" }).fideId).toBe("24600005");
  });

  it("FIDE federation code is the federation; empty → null", () => {
    expect(one({ land: "AUT" }).federation).toBe("AUT");
    expect(one({ land: "" }).federation).toBeNull();
  });

  it("the club name comes from vereine.csv by VKZ; an unknown VKZ leaves the club empty", () => {
    const clubs = new Map([["C0317", "SF Plochingen"]]);
    expect(one({ vkz: "C0317" }, clubs).club).toBe("SF Plochingen");
    expect(one({ vkz: "C9999" }, clubs).club).toBeNull();
  });

  it("the DWZ list never carries a K-factor", () => {
    expect(one({}).kFactor).toBeNull();
  });

  it("a name with an academic title stays as the list writes it", () => {
    expect(one({ name: '"Müller,Hans,Dr."' }).name).toBe("Müller,Hans,Dr.");
  });
});

describe("parseSpieler — whole file", () => {
  it("rows with an empty name are skipped, the rest kept in file order", () => {
    const content = [HEADER, line({ name: '"B,B"' }), line({ name: '""' }), line({ name: '"A,A"' })].join("\n");
    expect(parseSpieler(content, new Map()).entries.map((e) => e.name)).toEqual(["B,B", "A,A"]);
  });

  it("a truncated row (fewer than 10 columns) is skipped", () => {
    const content = `${HEADER}\n10001,C0317,1,A,"X,Y",M,D,1980,202601\n${line({ name: '"Ok,Ok"' })}`;
    expect(parseSpieler(content, new Map()).entries.map((e) => e.name)).toEqual(["Ok,Ok"]);
  });

  it("a row with exactly 10 columns (DWZ, no index / FIDE columns) is kept", () => {
    const content = `${HEADER}\n10001,C0317,1,A,"Kurz,Karl",M,D,1980,202601,1400`;
    const [e] = parseSpieler(content, new Map()).entries;
    expect(e).toMatchObject({ name: "Kurz,Karl", rating: 1400, dwzIndex: null, fideId: null, federation: null });
  });

  it("validity period = the newest evaluation week across rows (202552 < 202601)", () => {
    const content = [HEADER, line({ week: "202552" }), line({ week: "202601" }), line({ week: "" })].join("\n");
    expect(parseSpieler(content, new Map()).validityPeriod).toBe("202601");
  });

  it("only the header plus blank lines → no entries, null period", () => {
    expect(parseSpieler(`${HEADER}\n\n   \n`, new Map())).toEqual({ entries: [], validityPeriod: null });
  });

  it("an empty file is refused (no header row)", () => {
    expect(() => parseSpieler("", new Map())).toThrow();
  });

  it("one person with two club rows yields two entries with the same pkz and both statuses", () => {
    const content = [
      HEADER,
      line({ id: "500", vkz: "C0317", mgl: "7", status: "A" }),
      line({ id: "500", vkz: "C0327", mgl: "3", status: "P" }),
    ].join("\n");
    const { entries } = parseSpieler(content, new Map());
    expect(entries.map((e) => [e.pkz, e.nationalId, e.membershipActive])).toEqual([
      ["500", "C0317-7", true],
      ["500", "C0327-3", false],
    ]);
  });
});

describe("resolveSplitNameColumns", () => {
  it("finds Vorname / Nachname in any order and any case", () => {
    expect(resolveSplitNameColumns(`${HEADER},NACHNAME,Vorname`)).toEqual({ vorname: 16, nachname: 15 });
  });

  it("a header with only Vorname is not enough", () => {
    expect(resolveSplitNameColumns(`${HEADER},Vorname`)).toBeNull();
  });

  it("the combined 'Name,Vorname' header label is not mistaken for the split column", () => {
    expect(resolveSplitNameColumns('ID,VKZ,Mgl-Nr,Status,"Name,Vorname",Geschlecht')).toBeNull();
  });

  it("with split columns, a double surname with a comma-free space survives exactly", () => {
    const content = `${HEADER},Vorname,Nachname\n${line({ name: '"de la Cruz,Ana Maria"' })},Ana Maria,de la Cruz`;
    expect(parseSpieler(content, new Map()).entries[0].name).toBe("de la Cruz,Ana Maria");
  });
});

describe("parseVereine — the club names", () => {
  it("quoted club name with a comma keeps the comma", () => {
    const map = parseVereine('ZPS,LV,Verband,Vereinname\nC0317,C,C03,"Schachfreunde Plochingen, e.V."\n');
    expect(map.get("C0317")).toBe("Schachfreunde Plochingen, e.V.");
  });

  it("a later row with the same ZPS overwrites the earlier name (last wins)", () => {
    const map = parseVereine("ZPS,LV,Verband,Vereinname\nC0317,C,C03,Alt\nC0317,C,C03,Neu\n");
    expect(map.get("C0317")).toBe("Neu");
  });

  it("a row without a club name is ignored", () => {
    const map = parseVereine("ZPS,LV,Verband,Vereinname\nC0317,C,C03,\n");
    expect(map.size).toBe(0);
  });
});

describe("parseDwzZipStream — the real import path", () => {
  async function zipOf(files: Record<string, Buffer>): Promise<Buffer> {
    const zip = new JSZip();
    for (const [name, data] of Object.entries(files)) zip.file(name, data);
    return zip.generateAsync({ type: "nodebuffer" });
  }
  async function collect(buf: Buffer) {
    const all: DwzParsedEntry[] = [];
    const res = await parseDwzZipStream(buf, (b) => {
      all.push(...b);
    }, { batchSize: 2 });
    return { all, res };
  }

  it("windows-1252 umlauts in names and clubs decode; last line without newline is kept", async () => {
    const spieler = Buffer.from(
      [HEADER, line({ name: '"Größ,Jürgen"', vkz: "C0101" }), line({ name: '"Weiß,Änne"', vkz: "C0101" })].join("\r\n"),
      "latin1",
    );
    const vereine = Buffer.from("ZPS,LV,Verband,Vereinname\r\nC0101,C,C01,SV Ödheim\r\n", "latin1");
    const { all, res } = await collect(await zipOf({ "spieler.csv": spieler, "vereine.csv": vereine }));
    expect(all.map((e) => [e.name, e.club])).toEqual([
      ["Größ,Jürgen", "SV Ödheim"],
      ["Weiß,Änne", "SV Ödheim"],
    ]);
    expect(res.playerCount).toBe(2);
  });

  it("a ZIP without vereine.csv still imports players (club null)", async () => {
    const spieler = Buffer.from(`${HEADER}\n${line({})}\n`, "latin1");
    const { all } = await collect(await zipOf({ "LV-0/spieler.csv": spieler }));
    expect(all).toHaveLength(1);
    expect(all[0].club).toBeNull();
  });

  it("a ZIP without spieler.csv is refused", async () => {
    await expect(collect(await zipOf({ "vereine.csv": Buffer.from("x") }))).rejects.toThrow(/spieler\.csv/);
  });

  it("stream and buffered parse agree on every field of the same file", async () => {
    const text = [
      HEADER,
      line({ id: "1", name: '"A,A"', sex: "W", year: "0000", status: "P", title: "WIM", fideId: "123" }),
      line({ id: "2", name: '"B,B"', dwz: "", index: "", land: "" }),
      line({ id: "3", name: '"C,C"', week: "202603" }),
    ].join("\n");
    const buffered = parseSpieler(text, new Map());
    const { all, res } = await collect(await zipOf({ "spieler.csv": Buffer.from(text, "latin1") }));
    expect(all).toEqual(buffered.entries);
    expect(res.validityPeriod).toBe(buffered.validityPeriod);
  });
});
