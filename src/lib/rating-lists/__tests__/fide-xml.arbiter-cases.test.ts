/**
 * The arbiter uploads a FIDE rating list by hand (buffered parseFideXml) or
 * the nightly sync streams it (parseFideXmlStreamFromDisk). Both paths must
 * hand the arbiter the same players — the same name, the same FIDE id, the
 * same birth year. Expectations come from the FIDE XML layout
 * (<fideid>, <name>, <country>, <sex>, <title>, <rating>, <k>, <birthday>,
 * <flag>) and XML 1.0 entity rules.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFideXml, parseFideXmlStreamFromDisk, type ParsedRatingEntry } from "../fide-parser";

function player(fields: Record<string, string>): string {
  return `<player>${Object.entries(fields).map(([k, v]) => `<${k}>${v}</${k}>`).join("")}</player>`;
}
function list(players: string[], attrs = ""): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<playerslist${attrs}>${players.join("\n")}</playerslist>`;
}
async function streamed(xml: string): Promise<ParsedRatingEntry[]> {
  const dir = mkdtempSync(join(tmpdir(), "a21-fide-"));
  const path = join(dir, "list.xml");
  writeFileSync(path, xml, "utf-8");
  const out: ParsedRatingEntry[] = [];
  await parseFideXmlStreamFromDisk(path, (b) => {
    out.push(...b);
  });
  return out;
}
const base = { fideid: "4100018", name: "Muster, Max", country: "GER", sex: "M", rating: "2150" };

describe("parseFideXml — entities and ids (regression: buffered path left them raw)", () => {
  it("&apos; in a name is decoded: O'Neill, not O&apos;Neill", () => {
    const { entries } = parseFideXml(list([player({ ...base, name: "O&apos;Neill, Sean" })]));
    expect(entries[0].name).toBe("O'Neill, Sean");
  });

  it("&amp; is decoded to &", () => {
    const { entries } = parseFideXml(list([player({ ...base, name: "Smith &amp; Jones, Ann" })]));
    expect(entries[0].name).toBe("Smith & Jones, Ann");
  });

  it("a numeric character reference (&#252;) becomes ü", () => {
    const { entries } = parseFideXml(list([player({ ...base, name: "M&#252;ller, Hans" })]));
    expect(entries[0].name).toBe("Müller, Hans");
  });

  it("a FIDE id with a leading zero keeps it (ids are strings, not numbers)", () => {
    const { entries } = parseFideXml(list([player({ ...base, fideid: "0412345" })]));
    expect(entries[0].fideId).toBe("0412345");
  });

  it("a purely numeric name stays text", () => {
    const { entries } = parseFideXml(list([player({ ...base, name: "007" })]));
    expect(entries[0].name).toBe("007");
  });

  it("birthday 0000 is unknown on the buffered path too", () => {
    const { entries } = parseFideXml(list([player({ ...base, birthday: "0000" })]));
    expect(entries[0].birthDate).toBeNull();
  });

  it("a blank <fideid> is no FIDE id (null), not an empty string", () => {
    const { entries } = parseFideXml(list([player({ ...base, fideid: "   " })]));
    expect(entries[0].fideId).toBeNull();
  });
});

describe("parseFideXml — titles, flags, ratings", () => {
  it.each(["GM", "IM", "FM", "CM", "WGM", "WIM", "WFM", "WCM"])("title %s is kept verbatim", (title) => {
    expect(parseFideXml(list([player({ ...base, title })])).entries[0].title).toBe(title);
  });

  it.each([
    ["i", true],
    ["wi", true],
    ["I", true],
    [" wi ", true],
    ["w", false],
    ["", false],
  ])("flag %j → inactive %j", (flag, inactive) => {
    expect(parseFideXml(list([player({ ...base, flag })])).entries[0].inactive).toBe(inactive);
  });

  it.each([
    ["2150", 2150],
    [" 1001 ", 1001],
    ["0", 0],
  ])("rating %j → %i", (rating, expected) => {
    expect(parseFideXml(list([player({ ...base, rating })])).entries[0].rating).toBe(expected);
  });

  it.each([
    ["40", 40],
    ["20", 20],
    ["10", 10],
    ["0", null],
    ["", null],
  ])("K %j → %j", (k, expected) => {
    expect(parseFideXml(list([player({ ...base, k })])).entries[0].kFactor).toBe(expected);
  });

  it("<birthday>1990-05-04</birthday> keeps only the year", () => {
    expect(parseFideXml(list([player({ ...base, birthday: "1990-05-04" })])).entries[0].birthDate).toBe("1990");
  });

  it("the period attribute on the root is the validity period", () => {
    expect(parseFideXml(list([player(base)], ' period="2026-12"')).validityPeriod).toBe("2026-12");
  });

  it("a single <player> is still a list of one", () => {
    expect(parseFideXml(list([player(base)])).entries).toHaveLength(1);
  });

  it("an <!ENTITY> payload is refused before parsing", () => {
    expect(() => parseFideXml('<!DOCTYPE x [<!ENTITY a "b">]><playerslist/>')).toThrow(/DOCTYPE|ENTITY/);
  });
});

describe("buffered and streamed paths give the arbiter the same players", () => {
  const xml = list(
    [
      player({ ...base, name: "O&apos;Neill, Sean", fideid: "2500001", title: "WGM", flag: "wi", birthday: "0000", k: "40" }),
      player({ ...base, name: "Smith &amp; Co, Al", fideid: "0412345", birthday: "1987", k: "0" }),
      player({ ...base, name: "M&#252;ller, Hans", fideid: "4600000", title: "CM", flag: "i", birthday: "2001-03-04" }),
      player({ ...base, name: "  Spaces ,  Inside  ", fideid: " 77 ", country: " IND ", rating: "1400" }),
    ],
    ' period="2026-12"',
  );

  it("every field matches entry by entry", async () => {
    const fromStream = await streamed(xml);
    const fromBuffer = parseFideXml(xml).entries;
    expect(fromBuffer).toEqual(fromStream);
  });

  it("and the stream path itself decodes the entities", async () => {
    const names = (await streamed(xml)).map((e) => e.name);
    expect(names.slice(0, 3)).toEqual(["O'Neill, Sean", "Smith & Co, Al", "Müller, Hans"]);
  });
});
