import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  TOURNAMENT_CLONEABLE_FIELDS,
  TOURNAMENT_NON_CLONEABLE_FIELDS,
  cloneTournamentFields,
} from "../tournament-cloneable-fields";

/**
 * Drift guard for tournament duplication surfaces.
 *
 * copy/route.ts, split/route.ts, and backup.ts each used to enumerate the
 * Tournament columns by hand; they drifted (pairingEngine was missing from
 * all three, pairingAlgorithm from copy/split, the WAM-KO + self-service
 * settings from everywhere). These tests parse prisma/schema.prisma so that
 * ADDING a Tournament column fails CI until the column is classified as
 * cloneable or non-cloneable, and statically pin that every duplication
 * surface actually carries the cloneable set.
 */

const ROOT = join(__dirname, "..", "..", "..");

function tournamentScalarFields(): string[] {
  const schema = readFileSync(join(ROOT, "prisma", "schema.prisma"), "utf-8");
  const model = schema.match(/^model Tournament \{$[\s\S]*?^\}$/m)?.[0];
  expect(model, "Tournament model not found in schema.prisma").toBeTruthy();

  const modelNames = new Set(
    [...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]),
  );

  const fields: string[] = [];
  for (const line of model!.split("\n")) {
    const m = line.match(/^\s{2}(\w+)\s+([\w?]+)/);
    if (!m) continue;
    const [, name, rawType] = m;
    const baseType = rawType.replace(/[?[\]]+$/g, "");
    // Relation fields (their type is another model) are not columns.
    if (modelNames.has(baseType)) continue;
    if (rawType.endsWith("[]")) continue;
    fields.push(name);
  }
  return fields;
}

describe("TOURNAMENT_CLONEABLE_FIELDS classification", () => {
  const schemaFields = tournamentScalarFields();

  it("covers every Tournament column exactly once", () => {
    const cloneable = new Set<string>(TOURNAMENT_CLONEABLE_FIELDS);
    const nonCloneable = new Set(Object.keys(TOURNAMENT_NON_CLONEABLE_FIELDS));

    const unclassified = schemaFields.filter(
      (f) => !cloneable.has(f) && !nonCloneable.has(f),
    );
    expect(
      unclassified,
      "new Tournament column(s) must be classified in tournament-cloneable-fields.ts",
    ).toEqual([]);

    const both = [...cloneable].filter((f) => nonCloneable.has(f));
    expect(both, "field(s) classified twice").toEqual([]);
  });

  it("contains no stale fields that left the schema", () => {
    const schema = new Set(schemaFields);
    const stale = [
      ...TOURNAMENT_CLONEABLE_FIELDS,
      ...Object.keys(TOURNAMENT_NON_CLONEABLE_FIELDS),
    ].filter((f) => !schema.has(f));
    expect(stale).toEqual([]);
  });

  it("keeps the fields the reported regression was about", () => {
    expect(TOURNAMENT_CLONEABLE_FIELDS).toContain("pairingEngine");
    expect(TOURNAMENT_CLONEABLE_FIELDS).toContain("pairingAlgorithm");
  });
});

describe("cloneTournamentFields()", () => {
  it("picks exactly the cloneable fields off a row", () => {
    const row = Object.fromEntries([
      ...TOURNAMENT_CLONEABLE_FIELDS.map((f, i) => [f, i]),
      ["id", "t-1"],
      ["publicSlug", "slug"],
    ]) as Record<string, unknown> as Parameters<typeof cloneTournamentFields>[0];

    const picked = cloneTournamentFields(row);
    expect(Object.keys(picked).sort()).toEqual(
      [...TOURNAMENT_CLONEABLE_FIELDS].sort(),
    );
    expect(picked).not.toHaveProperty("id");
    expect(picked).not.toHaveProperty("publicSlug");
    expect(picked.pairingEngine).toBe(
      TOURNAMENT_CLONEABLE_FIELDS.indexOf("pairingEngine"),
    );
  });
});

describe("duplication surfaces consume the shared field set", () => {
  it("copy route spreads cloneTournamentFields", () => {
    const source = readFileSync(
      join(ROOT, "src", "app", "api", "tournaments", "[id]", "copy", "route.ts"),
      "utf-8",
    );
    expect(source).toContain("cloneTournamentFields(");
  });

  it("split route spreads cloneTournamentFields", () => {
    const source = readFileSync(
      join(ROOT, "src", "app", "api", "tournaments", "[id]", "split", "route.ts"),
      "utf-8",
    );
    expect(source).toContain("cloneTournamentFields(");
  });

  it("backup export spreads cloneTournamentFields and the restore path names every cloneable field", () => {
    const source = readFileSync(join(ROOT, "src", "lib", "backup.ts"), "utf-8");
    expect(source).toContain("cloneTournamentFields(");
    // buildTournamentData (restore) is hand-written because every field needs
    // a legacy-backup default — but it must still name each cloneable field.
    const restore = source.match(
      /export function buildTournamentData[\s\S]*?\n\}/,
    )?.[0];
    expect(restore, "buildTournamentData not found").toBeTruthy();
    const missing = TOURNAMENT_CLONEABLE_FIELDS.filter(
      (f) => !new RegExp(`\\b${f}:`).test(restore!),
    );
    expect(missing, "cloneable field(s) missing from backup restore").toEqual([]);
  });
});
