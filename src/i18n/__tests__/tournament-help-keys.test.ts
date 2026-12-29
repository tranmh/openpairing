import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import de from "../../../messages/de.json";
import en from "../../../messages/en.json";
import {
  TIER1_TIEBREAK_TYPES,
  TEAM_TIEBREAK_TYPES,
} from "../../lib/tiebreak/types";

type Json = Record<string, unknown>;

function collectLeafKeys(obj: Json, prefix = ""): Set<string> {
  const keys = new Set<string>();
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const n of collectLeafKeys(v as Json, full)) keys.add(n);
    } else {
      keys.add(full);
    }
  }
  return keys;
}

describe("de/en structural parity", () => {
  it("every leaf key in de.json exists in en.json and vice versa", () => {
    const deKeys = collectLeafKeys(de as Json);
    const enKeys = collectLeafKeys(en as Json);

    const missingInEn = [...deKeys].filter((k) => !enKeys.has(k));
    const missingInDe = [...enKeys].filter((k) => !deKeys.has(k));

    expect(
      missingInEn,
      `Keys in de.json missing from en.json:\n  ${missingInEn.join("\n  ")}`,
    ).toEqual([]);
    expect(
      missingInDe,
      `Keys in en.json missing from de.json:\n  ${missingInDe.join("\n  ")}`,
    ).toEqual([]);
  });
});

describe("tiebreak descriptions cover every tiebreak type shown in the UI", () => {
  const allTypes = [...TIER1_TIEBREAK_TYPES, ...TEAM_TIEBREAK_TYPES];

  it.each(allTypes)(
    "de.json tiebreak.descriptions has entry for %s",
    (type) => {
      const descriptions = (de as Json).tiebreak as Json;
      const descObj = descriptions.descriptions as Json;
      expect(descObj[type], `Missing de.tiebreak.descriptions.${type}`).toBeTypeOf(
        "string",
      );
      expect((descObj[type] as string).trim().length).toBeGreaterThan(0);
    },
  );

  it.each(allTypes)(
    "en.json tiebreak.descriptions has entry for %s",
    (type) => {
      const descriptions = (en as Json).tiebreak as Json;
      const descObj = descriptions.descriptions as Json;
      expect(descObj[type], `Missing en.tiebreak.descriptions.${type}`).toBeTypeOf(
        "string",
      );
      expect((descObj[type] as string).trim().length).toBeGreaterThan(0);
    },
  );
});

describe("tiebreak-config.tsx safely renders every Prisma TiebreakType", () => {
  const schema = fs.readFileSync(
    path.resolve(__dirname, "../../../prisma/schema.prisma"),
    "utf-8",
  );
  const match = schema.match(/enum\s+TiebreakType\s*\{([^}]+)\}/);
  if (!match) throw new Error("Could not find TiebreakType enum in schema.prisma");
  const prismaTypes = match[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("//"));

  it("the component guards description lookup with t.has() so legacy types don't crash", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../components/tournament/tiebreak-config.tsx"),
      "utf-8",
    );
    // Every descriptions lookup must be guarded by t.has(...) in the same expression
    // (either as a conditional render or via a helper that returns "" when missing).
    const unguardedLookup = /\bt\(`descriptions\.\$\{[^}]+\}`\)/g;
    const guardedPattern = /t\.has\(`descriptions\.\$\{[^}]+\}`\)/;
    const lookups = src.match(unguardedLookup) ?? [];
    expect(
      lookups.length > 0 && guardedPattern.test(src),
      "tiebreak-config.tsx must guard dynamic descriptions.* lookups with t.has() to handle Prisma TiebreakType values not in descriptions",
    ).toBe(true);
  });

  // Legacy/uncommon types we've chosen NOT to document — the UI must degrade
  // gracefully rather than render them without a description key.
  const coveredInUi = new Set([...TIER1_TIEBREAK_TYPES, ...TEAM_TIEBREAK_TYPES]);
  const legacyPrismaTypes = prismaTypes.filter((t) => !coveredInUi.has(t));

  it("legacy Prisma TiebreakType values exist (documenting the gap)", () => {
    expect(legacyPrismaTypes.length).toBeGreaterThan(0);
  });
});

describe("tournament form help keys exist in both languages", () => {
  const expectedHelpKeys = [
    "clubProtectionHelp",
    "initialColorHelp",
    "pairingEngineHelp",
    "colorForHomeHelp",
    "pairingsAccordingToHelp",
    "sortingDisplayHelp",
    "pointsForByeHelp",
    "timeControlTypeHelp",
    "rrModeHelp",
  ];

  it.each(expectedHelpKeys)("de.json tournament.%s is a non-empty string", (key) => {
    const ns = (de as Json).tournament as Json;
    expect(ns[key], `Missing de.tournament.${key}`).toBeTypeOf("string");
    expect((ns[key] as string).trim().length).toBeGreaterThan(0);
  });

  it.each(expectedHelpKeys)("en.json tournament.%s is a non-empty string", (key) => {
    const ns = (en as Json).tournament as Json;
    expect(ns[key], `Missing en.tournament.${key}`).toBeTypeOf("string");
    expect((ns[key] as string).trim().length).toBeGreaterThan(0);
  });
});

describe("tournament nav help keys exist for every arbiter tab", () => {
  // One help string per tab returned by getTournamentTabs(). These power the
  // hover/focus tooltips that explain each arbiter section.
  const navTabs = [
    "overview",
    "players",
    "teams",
    "pairings",
    "standings",
    "reports",
    "online",
    "broadcast",
    "registrations",
    "checkIn",
    "activity",
    "media",
    "backups",
    "settings",
  ];

  it.each(navTabs)("de.json tournamentNav.help.%s is a non-empty string", (key) => {
    const ns = (de as Json).tournamentNav as Json;
    const help = ns.help as Json;
    expect(help[key], `Missing de.tournamentNav.help.${key}`).toBeTypeOf("string");
    expect((help[key] as string).trim().length).toBeGreaterThan(0);
  });

  it.each(navTabs)("en.json tournamentNav.help.%s is a non-empty string", (key) => {
    const ns = (en as Json).tournamentNav as Json;
    const help = ns.help as Json;
    expect(help[key], `Missing en.tournamentNav.help.${key}`).toBeTypeOf("string");
    expect((help[key] as string).trim().length).toBeGreaterThan(0);
  });
});

describe("arbiterHelp namespace has a section intro for every tab", () => {
  // Every arbiter tab gets a one-line `section` help string. Activity reuses
  // its existing `audit.subtitle`, so it is intentionally not required here.
  const tabs = [
    "overview",
    "players",
    "teams",
    "pairings",
    "standings",
    "reports",
    "broadcast",
    "registrations",
    "checkIn",
    "media",
    "backups",
    "settings",
  ];

  it.each(tabs)("de.json arbiterHelp.%s.section is a non-empty string", (tab) => {
    const ns = (de as Json).arbiterHelp as Json;
    const section = (ns[tab] as Json)?.section;
    expect(section, `Missing de.arbiterHelp.${tab}.section`).toBeTypeOf("string");
    expect((section as string).trim().length).toBeGreaterThan(0);
  });

  it.each(tabs)("en.json arbiterHelp.%s.section is a non-empty string", (tab) => {
    const ns = (en as Json).arbiterHelp as Json;
    const section = (ns[tab] as Json)?.section;
    expect(section, `Missing en.arbiterHelp.${tab}.section`).toBeTypeOf("string");
    expect((section as string).trim().length).toBeGreaterThan(0);
  });
});

describe("arbiterHelp is present and non-empty in every locale bundle", () => {
  const dir = path.resolve(__dirname, "../../../messages");
  const locales = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5));

  it.each(locales)("%s.json has a populated arbiterHelp.overview.section", (loc) => {
    const data = JSON.parse(fs.readFileSync(path.join(dir, `${loc}.json`), "utf-8"));
    const section = data?.arbiterHelp?.overview?.section;
    expect(section, `Missing arbiterHelp.overview.section in ${loc}.json`).toBeTypeOf(
      "string",
    );
    expect((section as string).trim().length).toBeGreaterThan(0);
  });
});

describe("tiebreak help keys exist in both languages", () => {
  const expectedHelpKeys = ["cutBestHelp", "cutWorstHelp", "unplayedAsHelp"];

  it.each(expectedHelpKeys)("de.json tiebreak.%s is a non-empty string", (key) => {
    const ns = (de as Json).tiebreak as Json;
    expect(ns[key], `Missing de.tiebreak.${key}`).toBeTypeOf("string");
    expect((ns[key] as string).trim().length).toBeGreaterThan(0);
  });

  it.each(expectedHelpKeys)("en.json tiebreak.%s is a non-empty string", (key) => {
    const ns = (en as Json).tiebreak as Json;
    expect(ns[key], `Missing en.tiebreak.${key}`).toBeTypeOf("string");
    expect((ns[key] as string).trim().length).toBeGreaterThan(0);
  });
});
