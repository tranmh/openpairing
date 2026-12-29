import { describe, test, expect } from "vitest";
import { parseFideXml } from "../fide-parser";

function wrap(playerXml: string, rootAttrs = ""): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<playerslist${rootAttrs}>
${playerXml}
</playerslist>`;
}

function player(fields: Record<string, string | number | undefined>): string {
  const inner = Object.entries(fields)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `<${k}>${v}</${k}>`)
    .join("");
  return `<player>${inner}</player>`;
}

describe("parseFideXml", () => {
  test("parses a single player with all expected fields", () => {
    const xml = wrap(
      player({
        fideid: 1503014,
        name: "Carlsen, Magnus",
        country: "NOR",
        sex: "M",
        title: "GM",
        rating: 2839,
        birthday: "1990-11-30",
        k: 10,
      }),
    );
    const { entries, validityPeriod } = parseFideXml(xml);
    expect(validityPeriod).toBeNull();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual({
      name: "Carlsen, Magnus",
      title: "GM",
      rating: 2839,
      fideId: "1503014",
      nationalId: null,
      birthDate: "1990",
      federation: "NOR",
      sex: "M",
      club: null,
      kFactor: 10,
      inactive: false,
    });
  });

  test("parses multiple players (XML root with several <player> children)", () => {
    const xml = wrap(
      player({ fideid: 1, name: "A", rating: 2000 }) +
        player({ fideid: 2, name: "B", rating: 2100 }) +
        player({ fideid: 3, name: "C", rating: 2200 }),
    );
    const { entries } = parseFideXml(xml);
    expect(entries).toHaveLength(3);
    expect(entries.map((e) => e.fideId)).toEqual(["1", "2", "3"]);
    expect(entries.map((e) => e.rating)).toEqual([2000, 2100, 2200]);
  });

  test("skips players whose <rating> is missing or unparseable", () => {
    const xml = wrap(
      player({ fideid: 1, name: "Has Rating", rating: 1500 }) +
        // No rating element at all → "0" fallback → rating 0 → kept (matches
        // existing behavior: only NaN drops the row).
        player({ fideid: 2, name: "No Rating" }) +
        // Garbage rating → parseInt returns NaN → row dropped.
        `<player><fideid>3</fideid><name>NaN</name><rating>not-a-number</rating></player>`,
    );
    const { entries } = parseFideXml(xml);
    expect(entries.map((e) => e.fideId)).toEqual(["1", "2"]);
    expect(entries.find((e) => e.fideId === "2")?.rating).toBe(0);
  });

  test("supports all FIDE titles including women-specific and arena titles", () => {
    const titles = ["GM", "IM", "FM", "CM", "WGM", "WIM", "WFM", "WCM", "AGM", "NM"];
    const xml = wrap(
      titles
        .map((t, i) =>
          player({
            fideid: i + 1,
            name: `T${i}`,
            rating: 2000,
            title: t,
          }),
        )
        .join(""),
    );
    const { entries } = parseFideXml(xml);
    expect(entries.map((e) => e.title)).toEqual(titles);
  });

  test("treats blank or missing <title> as null", () => {
    const xml = wrap(
      player({ fideid: 1, name: "Blank", rating: 2000, title: "" }) +
        player({ fideid: 2, name: "Missing", rating: 2000 }),
    );
    const { entries } = parseFideXml(xml);
    expect(entries[0].title).toBeNull();
    expect(entries[1].title).toBeNull();
  });

  test("k-factor variants: 10, 20, 40, missing", () => {
    const xml = wrap(
      player({ fideid: 1, name: "K10", rating: 2400, k: 10 }) +
        player({ fideid: 2, name: "K20", rating: 1900, k: 20 }) +
        player({ fideid: 3, name: "K40", rating: 1500, k: 40 }) +
        player({ fideid: 4, name: "NoK", rating: 1500 }),
    );
    const { entries } = parseFideXml(xml);
    expect(entries.map((e) => e.kFactor)).toEqual([10, 20, 40, null]);
  });

  test("birthday extraction: full date, year-only, missing, '0000'", () => {
    const xml = wrap(
      player({ fideid: 1, name: "FullDate", rating: 2000, birthday: "1990-11-30" }) +
        player({ fideid: 2, name: "YearOnly", rating: 2000, birthday: "1985" }) +
        player({ fideid: 3, name: "Missing", rating: 2000 }) +
        player({ fideid: 4, name: "Zeros", rating: 2000, birthday: "0000" }),
    );
    const { entries } = parseFideXml(xml);
    // fast-xml-parser coerces "0000" to numeric 0; the parser's truthiness
    // guard then nulls it out — which matches what we want for "no birthday".
    expect(entries.map((e) => e.birthDate)).toEqual(["1990", "1985", null, null]);
  });

  test("missing <fideid> yields fideId: null but keeps the row", () => {
    const xml = wrap(player({ name: "Anonymous", rating: 1500 }));
    const { entries } = parseFideXml(xml);
    expect(entries).toHaveLength(1);
    expect(entries[0].fideId).toBeNull();
  });

  test("captures validityPeriod from root attribute period=\"...\"", () => {
    const xml = wrap(player({ fideid: 1, name: "X", rating: 2000 }), ' period="2026-05"');
    const { validityPeriod, entries } = parseFideXml(xml);
    expect(validityPeriod).toBe("2026-05");
    expect(entries).toHaveLength(1);
  });

  test("captures validityPeriod from a <period> child element", () => {
    const xml = `<?xml version="1.0"?>
<playerslist>
  <period>2026-05</period>
  ${player({ fideid: 1, name: "X", rating: 2000 })}
</playerslist>`;
    const { validityPeriod } = parseFideXml(xml);
    expect(validityPeriod).toBe("2026-05");
  });

  test("validityPeriod defaults to null when neither attribute nor element is present", () => {
    const xml = wrap(player({ fideid: 1, name: "X", rating: 2000 }));
    const { validityPeriod } = parseFideXml(xml);
    expect(validityPeriod).toBeNull();
  });

  test("sex is forwarded as M/F (string), missing → null", () => {
    const xml = wrap(
      player({ fideid: 1, name: "Male", rating: 2000, sex: "M" }) +
        player({ fideid: 2, name: "Female", rating: 2000, sex: "F" }) +
        player({ fideid: 3, name: "Unspecified", rating: 2000 }),
    );
    const { entries } = parseFideXml(xml);
    expect(entries.map((e) => e.sex)).toEqual(["M", "F", null]);
  });

  test("federation is the <country> ISO code", () => {
    const xml = wrap(
      player({ fideid: 1, name: "X", rating: 2000, country: "GER" }) +
        player({ fideid: 2, name: "Y", rating: 2000 }),
    );
    const { entries } = parseFideXml(xml);
    expect(entries[0].federation).toBe("GER");
    expect(entries[1].federation).toBeNull();
  });

  test("returns empty entries for an empty <playerslist/>", () => {
    const xml = `<?xml version="1.0"?><playerslist></playerslist>`;
    const { entries, validityPeriod } = parseFideXml(xml);
    expect(entries).toEqual([]);
    expect(validityPeriod).toBeNull();
  });

  // FIDE marks players with no rated game in the last 12 months via
  // <flag>i</flag> ("wi" for women). A bare "w" is NOT inactivity.
  test.each([
    ["i", true],
    ["wi", true],
    ["w", false],
    ["", false],
  ] as const)("flag %j → inactive=%s", (flag, expected) => {
    const xml = wrap(player({ fideid: 1, name: "A", rating: 2000, flag }));
    const { entries } = parseFideXml(xml);
    expect(entries[0].inactive).toBe(expected);
  });

  test("missing <flag> tag → inactive=false", () => {
    const xml = wrap(player({ fideid: 1, name: "A", rating: 2000 }));
    const { entries } = parseFideXml(xml);
    expect(entries[0].inactive).toBe(false);
  });
});
