import { describe, expect, test } from "vitest";
import {
  ID_LIKE_SLUG_RE,
  isStoredSlugSentBack,
  publicSlugField,
  RESERVED_SLUGS,
  SLUG_MESSAGES as M,
  slugProblems,
} from "../slug";
import { eventDefaults, eventFormSchema, parseEventUpdate } from "../event";
import { toEventDbData } from "../event-data";
import { tournamentDefaults, tournamentFormSchema } from "../tournament";
import { parseTournamentSettingsUpdate } from "../tournament-settings";
import { generateSlug, slugify } from "@/lib/slug";

/**
 * Decision D5.5 (docs/plans/arbiter-case-decisions.md): a new or changed
 * public slug — tournament or event, one rule — is words of a-z / 0-9 joined
 * by single hyphens, 3-80 characters, trimmed; blank = none given; not
 * shaped like a record id; not a reserved word. A stored slug sent back
 * unchanged keeps saving. Expected values worked out by hand from the rule.
 */

const A80 = "a".repeat(80);
const A81 = "a".repeat(81);
const CUID = "cmabc123def456ghi789jkl0m"; // "c" + 24 → id-shaped

// [input, problems] — the arbiter types this into a slug field.
const RULE_CASES: Array<[string, string[]]> = [
  // well formed
  ["open", []],
  ["open-2026", []],
  ["stuttgart-open-2026", []],
  ["a1b", []],
  ["abc", []],
  ["2026", []], // digits only: no id of this app (ids are cuid) — allowed
  ["123", []],
  ["550e8400-e29b-41d4-a716-446655440000", []], // UUID shape: hyphenated words, no id here — allowed
  ["bundesliga-runde-1-2026-27", []],
  [A80, []],
  ["c0ffee", []], // starts with c, but 6 long: not id-shaped
  ["cmabc123def456ghi789jkl0", []], // c + 23: not id-shaped
  ["cmabc123def456ghi789jkl0mn", []], // c + 25: not id-shaped
  ["mabc123def456ghi789jkl0mn", []], // 25 chars, no leading c
  ["cmabc123-def456ghi789jkl0m", []], // a hyphen: not id-shaped
  // uppercase
  ["Open", [M.charset]],
  ["OPEN-2026", [M.charset]],
  ["open-2026-B", [M.charset]],
  // spaces inside (spaces around are trimmed, below)
  ["open 2026", [M.charset]],
  ["open  2026", [M.charset]],
  ["open\t2026", [M.charset]],
  // doubled / end hyphens
  ["open--2026", [M.wellFormed]],
  ["a---b", [M.wellFormed]],
  ["-open", [M.wellFormed]],
  ["open-", [M.wellFormed]],
  ["-open-", [M.wellFormed]],
  ["---", [M.wellFormed]],
  ["--", [M.wellFormed, M.min]],
  // other characters
  ["open_2026", [M.charset]],
  ["open.2026", [M.charset]],
  ["open/2026", [M.charset]],
  ["open?x=1", [M.charset]],
  ["open%20", [M.charset]],
  ["schach&mehr", [M.charset]],
  // umlauts, ß, other scripts, emoji (a generated slug transliterates; a typed one is refused)
  ["groß-gerau", [M.charset]],
  ["münchen-open", [M.charset]],
  ["łódź", [M.charset]],
  ["café", [M.charset]],
  ["москва", [M.charset]],
  ["北京", [M.charset, M.min]],
  ["القاهرة", [M.charset]],
  ["open-♞", [M.charset]],
  ["open-🏆", [M.charset]],
  ["🏆🏆🏆", [M.charset]],
  // length
  ["ab", [M.min]],
  ["a", [M.min]],
  ["1", [M.min]],
  [A81, [M.max]],
  ["a-".repeat(41) + "a", [M.max]], // 83 chars, well formed otherwise
  ["A".repeat(81), [M.charset, M.max]],
  // id-shaped
  [CUID, [M.idLike]],
  ["c" + "0".repeat(24), [M.idLike]],
  ["c" + "z".repeat(24), [M.idLike]],
];

describe("slugProblems: the rule, one input at a time", () => {
  test.each(RULE_CASES)("%j → %j", (input, problems) => {
    expect(slugProblems(input)).toEqual(problems);
  });
});

describe("reserved words: a static route beside the slug segment", () => {
  test("tournament: 'map' (/api/public/tournaments/map) is reserved", () => {
    expect(slugProblems("map", RESERVED_SLUGS.tournament)).toEqual([M.reserved]);
  });
  test.each(["maps", "map-2026", "open-map", "karte"])("tournament: %j is not reserved", (s) => {
    expect(slugProblems(s, RESERVED_SLUGS.tournament)).toEqual([]);
  });
  test("event: no reserved word (no static sibling of /public/events/[eventSlug])", () => {
    expect(RESERVED_SLUGS.event).toEqual([]);
    expect(slugProblems("map", RESERVED_SLUGS.event)).toEqual([]);
  });
});

describe("generated slugs always meet the rule (create with a blank slug)", () => {
  test.each([
    "Stuttgart Open 2026",
    "Groß-Gerauer Schnellschach",
    "Łódź Chess Festival",
    "Café  --  Turnier",
    "  ---  ",
    "北京公开赛",
    "🏆",
    "x",
    "A".repeat(200),
    "Ünterländer Mannschafts-Blitz – Runde 3 / Gruppe B (Senioren 65+)",
  ])("generateSlug(%j)", (name) => {
    const slug = generateSlug(name);
    expect(slugProblems(slug, RESERVED_SLUGS.tournament)).toEqual([]);
    expect(ID_LIKE_SLUG_RE.test(slug)).toBe(false);
  });
  test("transliteration of D5.8 in a generated slug", () => {
    expect(slugify("Groß-Gerau Ölmühle")).toBe("gross-gerau-oelmuehle");
  });
});

// The field as both schemas carry it.
const SCHEMAS = [
  ["tournament", (slug: unknown) => tournamentFormSchema.safeParse({ ...tournamentDefaults, name: "Open", publicSlug: slug })],
  ["event", (slug: unknown) => eventFormSchema.safeParse({ name: "Festival", publicSlug: slug })],
] as const;

describe.each(SCHEMAS)("%s form schema: the shared field", (_kind, parse) => {
  test.each(RULE_CASES.filter(([, p]) => p.length === 0).map(([s]) => s))("accepts %j", (slug) => {
    const r = parse(slug);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.publicSlug).toBe(slug);
  });
  test.each(RULE_CASES.filter(([, p]) => p.length > 0))("refuses %j with %j", (slug, problems) => {
    const r = parse(slug);
    expect(r.success).toBe(false);
    if (!r.success) {
      const messages = r.error.issues.filter((i) => i.path[0] === "publicSlug").map((i) => i.message);
      expect(messages).toEqual(problems);
    }
  });
  test.each([
    ["", ""],
    ["   ", ""],
    ["\t\n", ""],
    ["  open-2026  ", "open-2026"],
    [" open ", "open"],
  ])("trims %j → %j (blank = none given)", (slug, out) => {
    const r = parse(slug);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.publicSlug).toBe(out);
  });
  test("absent = none given", () => {
    expect(parse(undefined).success).toBe(true);
  });
  test.each([null, 42, true, ["open"], { s: "open" }])("refuses a non-string %j", (v) => {
    expect(parse(v).success).toBe(false);
  });
  test("an id-shaped slug is refused", () => {
    expect(parse(CUID).success).toBe(false);
  });
});

test("tournament 'map' refused, event 'map' accepted", () => {
  expect(SCHEMAS[0][1]("map").success).toBe(false);
  expect(SCHEMAS[1][1]("map").success).toBe(true);
});

test("publicSlugField without reserved words accepts 'map'", () => {
  expect(publicSlugField().safeParse("map").success).toBe(true);
});

describe("isStoredSlugSentBack", () => {
  test.each([
    ["open-", "open-", true],
    ["Open 2026", "Open 2026", true],
    ["open-2026", "open-2026", true],
    ["open-", "open", false],
    ["Open", "open", false], // case-only change is a change
    ["open-", " open-", false],
    ["", "", false], // nothing stored: nothing to keep
    ["", "open", false],
    [undefined, "open", false],
    [null, "open", false],
    ["open", null, false],
    ["open", undefined, false],
  ])("sent %j, stored %j → %j", (sent, stored, out) => {
    expect(isStoredSlugSentBack(sent, stored)).toBe(out);
  });
});

// ---------------------------------------------------------------------------
// Event PUT: the full form, the stored slug

const form = (over: Record<string, unknown> = {}) => ({ ...eventDefaults, name: "Festival 2026", ...over });

describe("parseEventUpdate: a stored slug sent back unchanged keeps saving", () => {
  // Stored before the rule existed (the old rule allowed hyphens anywhere);
  // the last ones break even the old rule (written by hand into the DB).
  const LEGACY = ["open-", "-open", "a--b", "-x-", "open--2026-", "Open-2026", "groß-gerau", "ab", CUID, A81];

  test.each(LEGACY)("legacy %j sent back + other fields changed → saved, slug kept", (stored) => {
    const out = parseEventUpdate(form({ publicSlug: stored, location: "Stuttgart", organizer: "SV" }), stored);
    expect(out.publicSlug).toBe(stored);
    expect(out.location).toBe("Stuttgart");
    expect(out.organizer).toBe("SV");
  });

  test.each(LEGACY)("legacy %j changed to another invalid one → refused", (stored) => {
    expect(() => parseEventUpdate(form({ publicSlug: `${stored}--x` }), stored)).toThrow();
  });

  test.each(LEGACY.filter((s) => s !== CUID && s !== A81 && s !== "ab"))(
    "legacy %j changed to a well-formed one → saved",
    (stored) => {
      expect(parseEventUpdate(form({ publicSlug: "open-2026" }), stored).publicSlug).toBe("open-2026");
    },
  );

  test("legacy slug kept, but another field invalid → refused for that field only", () => {
    try {
      parseEventUpdate(form({ publicSlug: "open-", email: "not-an-email" }), "open-");
      expect.unreachable();
    } catch (err) {
      const paths = (err as { issues: { path: PropertyKey[] }[] }).issues.map((i) => i.path[0]);
      expect(paths).toEqual(["email"]);
    }
  });

  test("case-only change of a legacy uppercase slug to lowercase → saved", () => {
    expect(parseEventUpdate(form({ publicSlug: "open-2026" }), "Open-2026").publicSlug).toBe("open-2026");
  });
  test("case-only change of a valid slug to uppercase → refused", () => {
    expect(() => parseEventUpdate(form({ publicSlug: "Open-2026" }), "open-2026")).toThrow();
  });
  test("the stored slug with spaces around is a change → trimmed, checked", () => {
    expect(() => parseEventUpdate(form({ publicSlug: " open- " }), "open-")).toThrow();
    expect(parseEventUpdate(form({ publicSlug: " open-2026 " }), "open-").publicSlug).toBe("open-2026");
  });
  test("blank slug → '' (the route keeps the stored one)", () => {
    expect(parseEventUpdate(form({ publicSlug: "" }), "open-").publicSlug).toBe("");
    expect(parseEventUpdate(form({ publicSlug: "   " }), "open-").publicSlug).toBe("");
  });
  test("no stored slug known (row gone): the plain rule", () => {
    expect(() => parseEventUpdate(form({ publicSlug: "open-" }), null)).toThrow();
    expect(() => parseEventUpdate(form({ publicSlug: "open-" }), undefined)).toThrow();
  });
  test("a valid stored slug sent back: unchanged", () => {
    expect(parseEventUpdate(form({ publicSlug: "open-2026" }), "open-2026").publicSlug).toBe("open-2026");
  });
  test("missing name still refused even with the stored slug", () => {
    expect(() => parseEventUpdate({ publicSlug: "open-" }, "open-")).toThrow();
  });
  test.each([null, "x", 42, []])("a non-object body %j → the schema's 400", (body) => {
    expect(() => parseEventUpdate(body, "open-")).toThrow();
  });
});

describe("toEventDbData: the slug written", () => {
  const v = (publicSlug: string) => eventFormSchema.parse(form({ publicSlug }));
  test("given slug written as is", () => {
    expect(toEventDbData(v("open-2026"), { publicSlug: "old" }).publicSlug).toBe("open-2026");
  });
  test("blank on edit keeps the stored slug (the public URL never moves)", () => {
    expect(toEventDbData(v(""), { publicSlug: "open-" }).publicSlug).toBe("open-");
    expect(toEventDbData(v("   "), { publicSlug: "festival-2026" }).publicSlug).toBe("festival-2026");
  });
  test("blank on create generates one from the name, meeting the rule", () => {
    const slug = toEventDbData(v("")).publicSlug;
    expect(slug).toMatch(/^festival-2026-[a-z0-9]+$/);
    expect(slugProblems(slug)).toEqual([]);
  });
  test("blank on create, name of umlauts → transliterated", () => {
    const slug = toEventDbData(eventFormSchema.parse(form({ name: "Groß Ölbronn", publicSlug: "" }))).publicSlug;
    expect(slug).toMatch(/^gross-oelbronn-[a-z0-9]+$/);
  });
});

// ---------------------------------------------------------------------------
// Tournament settings PUT: the same rule (pinned beside the event's)

describe("parseTournamentSettingsUpdate: the same stored-slug rule as the event", () => {
  const stored = { ...tournamentDefaults, name: "Open", publicSlug: "open-" } as Record<string, unknown>;
  test("legacy slug sent back unchanged + name changed → saved", () => {
    expect(parseTournamentSettingsUpdate({ name: "Open 2", publicSlug: "open-" }, stored).publicSlug).toBe("open-");
  });
  test("legacy slug changed to another invalid one → refused", () => {
    expect(() => parseTournamentSettingsUpdate({ publicSlug: "open--" }, stored)).toThrow();
  });
  test("changed to an id-shaped slug → refused", () => {
    expect(() => parseTournamentSettingsUpdate({ publicSlug: CUID }, stored)).toThrow();
  });
  test("changed to 'map' → refused", () => {
    expect(() => parseTournamentSettingsUpdate({ publicSlug: "map" }, stored)).toThrow();
  });
  test("a stored 'map' sent back unchanged → saved", () => {
    expect(parseTournamentSettingsUpdate({ publicSlug: "map" }, { ...stored, publicSlug: "map" }).publicSlug).toBe("map");
  });
});
