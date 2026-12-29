import { describe, it, expect, vi, afterEach } from "vitest";
import { slugify, generateSlug, deriveSlug } from "../slug";
import { cn } from "../utils";

/**
 * Public URLs of a tournament as the arbiter names it: umlauts, accents,
 * club names with punctuation, non-Latin scripts, very long names, copies
 * and splits of a tournament. Slugs land in an @unique column: 3–80 chars,
 * [a-z0-9-], no leading / trailing / double hyphen, the time suffix intact.
 */

const VALID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const T = new Date("2026-12-15T10:00:00.000Z").getTime();
const SUFFIX = T.toString(36);

afterEach(() => vi.useRealTimers());

function at<T>(ms: number, fn: () => T): T {
  vi.useFakeTimers();
  vi.setSystemTime(ms);
  return fn();
}

describe("slugify: names an arbiter types", () => {
  it.each([
    ["Bayerische Meisterschaft 2026", "bayerische-meisterschaft-2026"],
    ["Württemberg Open", "wuerttemberg-open"],
    ["Café de la Paix", "cafe-de-la-paix"],
    ["Łódź", "lodz"],
    ["SK Göppingen 1912 e.V.", "sk-goeppingen-1912-e-v"],
    ["U12/U14 – Jugend", "u12-u14-jugend"],
    ["  --Open--  ", "open"],
    ["A&B Cup!!!", "a-b-cup"],
    ["Señor Peña", "senor-pena"],
    ["Čestmír Šťastný", "cestmir-stastny"],
    ["Ørsted Ærø", "orsted-aero"],
    ["Groß-Gerau", "gross-gerau"],
    ["ÄÖÜ ẞ", "aeoeue-ss"],
    ["Schach_Club", "schach-club"],
    ["100", "100"],
    ["Rapid\tBlitz\nOpen", "rapid-blitz-open"],
  ])("%j → %j", (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });

  it.each([["Шахматный турнир"], ["国际象棋"], ["شطرنج"], ["♔♕♖"], ["🏆"], ["---"]])(
    "%j has no Latin letters: empty slug",
    (name) => expect(slugify(name)).toBe(""),
  );

  it("a mixed Latin / Cyrillic name keeps only the Latin part", () => {
    expect(slugify("Open Москва 2026")).toBe("open-2026");
  });

  it("is idempotent", () => {
    for (const n of ["Württemberg Open", "a--b", "X Y Z", "élan"]) expect(slugify(slugify(n))).toBe(slugify(n));
  });

  it("precomposed and decomposed umlauts give the same slug", () => {
    expect(slugify("Müller")).toBe(slugify("Müller"));
  });
});

describe("generateSlug: a new tournament's public slug", () => {
  it("name plus the base-36 time suffix", () => {
    expect(at(T, () => generateSlug("Württemberg Open"))).toBe(`wuerttemberg-open-${SUFFIX}`);
  });

  it.each([["Шахматы"], [""], ["ab"], ["!!"], ["Ø"]])(
    "%j (fewer than 3 slug chars) falls back to 'tournament'",
    (name) => expect(at(T, () => generateSlug(name))).toBe(`tournament-${SUFFIX}`),
  );

  it("exactly 3 slug chars are kept", () => {
    expect(at(T, () => generateSlug("U12"))).toBe(`u12-${SUFFIX}`);
  });

  it("the same name a millisecond later gives another slug (copies do not collide)", () => {
    const a = at(T, () => generateSlug("Open"));
    const b = at(T + 1, () => generateSlug("Open"));
    expect(a).not.toBe(b);
  });

  it.each([79, 80, 81, 200, 1000])("a %i-char name stays within 80 chars, valid, suffix kept", (len) => {
    const slug = at(T, () => generateSlug("x".repeat(len)));
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug).toMatch(VALID);
    expect(slug.endsWith(`-${SUFFIX}`)).toBe(true);
  });

  it("truncation at a word boundary leaves no double hyphen", () => {
    const name = Array.from({ length: 40 }, () => "ab").join(" ");
    const slug = at(T, () => generateSlug(name));
    expect(slug).toMatch(VALID);
  });
});

describe("deriveSlug: copies, splits and imports", () => {
  it("source plus label plus suffix", () => {
    expect(at(T, () => deriveSlug("open-2026", "Gruppe A"))).toBe(`open-2026-gruppe-a-${SUFFIX}`);
  });

  it("a label that slugifies to nothing is dropped", () => {
    expect(at(T, () => deriveSlug("open-2026", "§§§"))).toBe(`open-2026-${SUFFIX}`);
  });

  it("a non-Latin category label is dropped, not left as a double hyphen", () => {
    expect(at(T, () => deriveSlug("open", "Группа"))).toBe(`open-${SUFFIX}`);
  });

  it("split into categories gives one distinct slug per label in the same millisecond", () => {
    const slugs = at(T, () => ["U10", "U12", "U14", "Other"].map((l) => deriveSlug("jugend-2026", l)));
    expect(new Set(slugs).size).toBe(4);
  });

  it("a label that looks like the suffix still keeps the real suffix last", () => {
    expect(at(T, () => deriveSlug("cup", SUFFIX))).toBe(`cup-${SUFFIX}-${SUFFIX}`);
  });

  it("a long source plus a long label stays valid and ≤ 80 chars", () => {
    const slug = at(T, () => deriveSlug("a".repeat(70), "Kategorie Senioren ab 65 Jahre"));
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug).toMatch(VALID);
    expect(slug.endsWith(SUFFIX)).toBe(true);
  });
});

describe("cn: class names (tailwind-merge)", () => {
  it("a later conflicting utility wins", () => expect(cn("p-2", "p-4")).toBe("p-4"));
  it("falsy entries are dropped", () => expect(cn("a", false, null, undefined, "", "b")).toBe("a b"));
  it("conditional object syntax", () => expect(cn({ "row-withdrawn": true, hidden: false })).toBe("row-withdrawn"));
});
