import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  dashboardPlayerRows,
  playerRowsForAccess,
  READ_ONLY_HIDDEN_PLAYER_FIELDS,
  seesFullPlayerRows,
  stripReadOnlyPlayerFields,
} from "@/lib/player-read-only";

const ROW = {
  id: "p1",
  name: "Anna",
  ratingNational: 1800,
  birthDate: "2010-01-01T00:00:00.000Z",
  publicRemark: "public note",
  email: "anna@example.com",
  registeredBy: { name: "Parent", email: "p@example.com" },
  claimCode: "ABC123",
  staffRemark: "staff note",
};

describe("player rows for the read-only tier", () => {
  test("the hidden list is exactly the four staff-only columns", () => {
    expect([...READ_ONLY_HIDDEN_PLAYER_FIELDS].sort()).toEqual(
      ["claimCode", "email", "registeredBy", "staffRemark"].sort(),
    );
  });

  test("strip removes them and keeps everything else, the public remark included", () => {
    const stripped = stripReadOnlyPlayerFields(ROW);
    for (const f of READ_ONLY_HIDDEN_PLAYER_FIELDS) expect(stripped).not.toHaveProperty(f);
    expect(stripped).toEqual({
      id: "p1",
      name: "Anna",
      ratingNational: 1800,
      birthDate: "2010-01-01T00:00:00.000Z",
      publicRemark: "public note",
    });
    // The input is not mutated.
    expect(ROW.staffRemark).toBe("staff note");
  });

  test("owner, FULL and OPERATIONS see full rows", () => {
    for (const access of ["OWNER", "FULL", "OPERATIONS"] as const) {
      expect(seesFullPlayerRows(access)).toBe(true);
      expect(playerRowsForAccess([ROW], access)[0]).toBe(ROW);
    }
  });

  test("READ_ONLY and unknown access (fail closed) get stripped rows", () => {
    for (const access of ["READ_ONLY", null, undefined] as const) {
      expect(seesFullPlayerRows(access)).toBe(false);
      const [row] = playerRowsForAccess([ROW], access);
      expect(row).not.toHaveProperty("staffRemark");
      expect(row).not.toHaveProperty("email");
      expect(row).not.toHaveProperty("registeredBy");
      expect(row).not.toHaveProperty("claimCode");
      expect(row).toHaveProperty("publicRemark", "public note");
    }
  });
});

describe("dashboard players page payload", () => {
  const DB_ROW = {
    ...ROW,
    birthDate: new Date(Date.UTC(2010, 0, 1)),
    createdAt: new Date("2026-01-02T03:04:05.000Z"),
    updatedAt: new Date("2026-01-03T03:04:05.000Z"),
  };

  test("a read-only arbiter's payload carries no staff-only column (the existing leak of email / registeredBy / claimCode too)", () => {
    const [row] = dashboardPlayerRows([DB_ROW], "READ_ONLY");
    for (const f of READ_ONLY_HIDDEN_PLAYER_FIELDS) expect(row).not.toHaveProperty(f);
    expect(JSON.stringify(row)).not.toContain("staff note");
    expect(row).toMatchObject({
      birthDate: "2010-01-01T00:00:00.000Z",
      createdAt: "2026-01-02T03:04:05.000Z",
      publicRemark: "public note",
    });
  });

  test("the owner's payload keeps them, dates as ISO strings", () => {
    const [row] = dashboardPlayerRows([DB_ROW], "OWNER");
    expect(row).toMatchObject({
      staffRemark: "staff note",
      email: "anna@example.com",
      claimCode: "ABC123",
      updatedAt: "2026-01-03T03:04:05.000Z",
    });
  });

  test("the players page builds its client payload through the helper with the viewer's access", () => {
    const src = readFileSync(
      path.resolve(__dirname, "../../app/(dashboard)/tournaments/[id]/players/page.tsx"),
      "utf8",
    );
    expect(src).toContain("dashboardPlayerRows(tournament.players, access?.access)");
    expect(src).toMatch(/initialPlayers=\{players as never\}/);
    // No second, unfiltered spread of the raw rows into the client payload.
    expect(src).not.toMatch(/tournament\.players\.map\(\(p\) => \(\{\s*\.\.\.p/);
  });
});
