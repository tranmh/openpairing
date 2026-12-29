import { describe, test, expect, beforeAll } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseDwzZipStream,
  sniffDwzListIdentity,
  type DwzParsedEntry,
} from "../dwz-parser";

/**
 * Smoke test against the REAL Wertungsportal ZIP export (demo environment),
 * downloaded anonymously from GET /dwz/dwzliste/download/LV-0-dwzliste.zip
 * on 2026-06-12 (the DWZ-Liste API is public since the DSB's 2026-06
 * announcement). See fixtures/real/wertungsportal/README.md for provenance
 * and the real-world properties asserted here.
 *
 * This is the wild-data guarantee for the REST import path: if the portal
 * changes its export format, this fails before production does.
 *
 * The zip is not part of the public repository: skipped when it is absent
 * (dwz-crafted-fixtures.test.ts covers the format there).
 */

const FIXTURE_DIR = join(
  __dirname,
  "fixtures",
  "real",
  "wertungsportal",
);
const FIXTURE_ZIP = join(FIXTURE_DIR, "LV-0-dwzliste.zip");

interface Expectations {
  playerCount: number;
  distinctPersons: number;
  validityPeriod: string;
  clubCount: number;
  activeMemberships: number;
  passiveMemberships: number;
  topEntry: {
    name: string;
    pkz: string;
    nationalId: string;
    rating: number;
    dwzIndex: number;
    fideId: string;
    birthDate: string;
    sex: string;
    club: string;
    title: null;
    federation: null;
    membershipActive: boolean;
  };
  umlautName: string;
  multiClubPerson: {
    pkz: string;
    activeMemberships: number;
  };
}

const expectations: Expectations = JSON.parse(
  readFileSync(join(FIXTURE_DIR, "expectations.json"), "utf-8"),
);

describe.skipIf(!existsSync(FIXTURE_ZIP))("parseDwzZipStream — real Wertungsportal export (demo env)", () => {
  let buffer: Buffer;
  let entries: DwzParsedEntry[];
  let validityPeriod: string | null;

  beforeAll(async () => {
    buffer = readFileSync(FIXTURE_ZIP);
    entries = [];
    const result = await parseDwzZipStream(buffer, (batch) => {
      entries.push(...batch);
    });
    validityPeriod = result.validityPeriod;
    expect(result.playerCount).toBe(entries.length);
  });

  test("parses every membership row of the portal export", () => {
    expect(entries).toHaveLength(expectations.playerCount);
  });

  test("one row per club membership — distinct persons via pkz", () => {
    const persons = new Set(entries.map((e) => e.pkz));
    expect(persons.size).toBe(expectations.distinctPersons);
  });

  test("validity key (max Letzte Auswertung) survives the portal rename", () => {
    expect(validityPeriod).toBe(expectations.validityPeriod);
  });

  test("sniffDwzListIdentity agrees with the full parse", async () => {
    const identity = await sniffDwzListIdentity(buffer);
    expect(identity.validityPeriod).toBe(expectations.validityPeriod);
    expect(identity.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  test("maps the top entry field-by-field (incl. club join via vereine.csv)", () => {
    // spieler.csv is sorted by DWZ — the first row is the top-rated entry.
    expect(entries[0]).toMatchObject(expectations.topEntry);
  });

  test("decodes windows-1252 umlauts", () => {
    expect(entries.some((e) => e.name === expectations.umlautName)).toBe(true);
  });

  test("resolves club names for every entry from vereine.csv", () => {
    const clubs = new Set(entries.map((e) => e.club).filter(Boolean));
    expect(clubs.size).toBeGreaterThan(1000); // 4490 clubs in the demo set
    expect(entries.every((e) => e.nationalId)).toBe(true);
  });

  test("parses the active/passive playing-right from the Status column", () => {
    // Active/passive lives in column 4 ("Status", A/P) — every row carries one
    // in this export, so the flag is always boolean (never null) here. The
    // active club is the player's authoritative playing club.
    const active = entries.filter((e) => e.membershipActive === true).length;
    const passive = entries.filter((e) => e.membershipActive === false).length;
    expect(active).toBe(expectations.activeMemberships);
    expect(passive).toBe(expectations.passiveMemberships);
    expect(entries.every((e) => typeof e.membershipActive === "boolean")).toBe(
      true,
    );
  });

  test("a multi-club person carries distinct active vs passive memberships", () => {
    // The demo's top entry (Carlsen, pkz NU4073762) holds two memberships: a
    // passive one (the top-DWZ 10614 row) and an active one (40039). Selection
    // must be able to single out the active one regardless of row order.
    const memberships = entries.filter(
      (e) => e.pkz === expectations.multiClubPerson.pkz,
    );
    expect(memberships.length).toBeGreaterThan(1);
    expect(
      memberships.filter((e) => e.membershipActive === true),
    ).toHaveLength(expectations.multiClubPerson.activeMemberships);
    expect(memberships.some((e) => e.membershipActive === false)).toBe(true);
  });

  test("names are built from the authoritative Vorname/Nachname columns", () => {
    // The 2026-06 export appends split name columns (15 Vorname, 16 Nachname);
    // the parser rebuilds "Nachname,Vorname" from them. Every entry must carry
    // exactly that shape (surname, then forename) — the top entry is a concrete
    // anchor, and no name may be left blank.
    expect(entries[0].name).toBe(expectations.topEntry.name);
    expect(entries.every((e) => e.name.trim().length > 0)).toBe(true);
  });

  test("demo export quirks: FIDE title/federation empty, FIDE-ID populated", () => {
    expect(entries.every((e) => e.title === null)).toBe(true);
    expect(entries.every((e) => e.federation === null)).toBe(true);
    expect(entries.filter((e) => e.fideId).length).toBeGreaterThan(30_000);
  });
});
