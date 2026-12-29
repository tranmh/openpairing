import { describe, test, expect } from "vitest";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import {
  parseVerbaende,
  parseVereineOrg,
  resolveOrgHierarchy,
  parseOrgStructureFromZip,
} from "../verband-parser";

const VERBAENDE_CSV = `Verbandnummer,Landesverband,UebergeordneterVerband,Verbandname
000,0,,Deutschland
100,1,000,Baden
101,1,100,Mannheim
C00,C,000,Württemberg
C03,C,C00,Bezirk Neckar-Fils
200,2,000,Bayern
210,2,200,Mittelfranken
211,2,210,Mittelfranken-Mitte
`;

const VEREINE_CSV = `ZPS-Nummer,Landesverband,UebergeordneterVerband,Vereinsname
10102,1,101,SC Viernheim 1934 e.V.
C0327,C,C03,SF Plochingen
C0001,C,C00,Direkt unterm LV e.V.
21105,2,211,SK Kreisverein Bayern
X9999,X,X42,Waisenkind ohne bekannten Verband
`;

describe("parseVerbaende", () => {
  test("parses the tree rows, root has null parent", () => {
    const rows = parseVerbaende(VERBAENDE_CSV);
    expect(rows).toHaveLength(8);
    expect(rows[0]).toEqual({ code: "000", lvCode: "0", parentCode: null, name: "Deutschland" });
    expect(rows.find((r) => r.code === "C03")).toEqual({
      code: "C03",
      lvCode: "C",
      parentCode: "C00",
      name: "Bezirk Neckar-Fils",
    });
  });
});

describe("parseVerbaende — duplicate Verbandnummer (Württemberg Kreis quirk)", () => {
  // Real DSB exports reuse a Bezirk's code for its Kreise, parenting them to
  // themselves: `C01,C,C00,Bezirk Oberschwaben` is followed by
  // `C01,C,C01,Kreis Oberschwaben Nord` and `C01,C,C01,Kreis Oberschwaben Süd`.
  const DUPED_CSV = `Verbandnummer,Landesverband,UebergeordneterVerband,Verbandname
000,0,,Deutschland
C00,C,000,Württemberg
C01,C,C00,Bezirk Oberschwaben
C01,C,C01,Kreis Oberschwaben Nord
C01,C,C01,Kreis Oberschwaben Süd
`;

  test("keeps one row per code, preferring the non-self-referencing entity", () => {
    const rows = parseVerbaende(DUPED_CSV);
    const c01Rows = rows.filter((r) => r.code === "C01");
    expect(c01Rows).toHaveLength(1);
    expect(c01Rows[0]).toEqual({
      code: "C01",
      lvCode: "C",
      parentCode: "C00",
      name: "Bezirk Oberschwaben",
    });
  });

  test("self-referencing first occurrence is replaced by a later real entity", () => {
    const rows = parseVerbaende(
      "h\n000,0,,Deutschland\nC00,C,000,Württemberg\nC01,C,C01,Kreis zuerst\nC01,C,C00,Bezirk Oberschwaben\n",
    );
    expect(rows.filter((r) => r.code === "C01")).toEqual([
      { code: "C01", lvCode: "C", parentCode: "C00", name: "Bezirk Oberschwaben" },
    ]);
  });

  test("clubs under the shared code resolve to the Bezirk, not a dead cycle", () => {
    const verbaende = parseVerbaende(DUPED_CSV);
    const [club] = resolveOrgHierarchy(verbaende, [
      { zps: "C0112", parentCode: "C01" },
    ]);
    expect(club).toEqual({ zps: "C0112", lvCode: "C00", bezirkCode: "C01" });
  });
});

describe("resolveOrgHierarchy", () => {
  const verbaende = parseVerbaende(VERBAENDE_CSV);
  const vereine = parseVereineOrg(VEREINE_CSV);
  const byZps = new Map(
    resolveOrgHierarchy(verbaende, vereine).map((c) => [c.zps, c]),
  );

  test("two-level chain: club under a Bezirk", () => {
    expect(byZps.get("C0327")).toEqual({ zps: "C0327", lvCode: "C00", bezirkCode: "C03" });
    expect(byZps.get("10102")).toEqual({ zps: "10102", lvCode: "100", bezirkCode: "101" });
  });

  test("three-level chain (Bayern Kreis): Bezirk = depth-2 ancestor, not the Kreis", () => {
    expect(byZps.get("21105")).toEqual({ zps: "21105", lvCode: "200", bezirkCode: "210" });
  });

  test("club hanging directly under the LV has no Bezirk", () => {
    expect(byZps.get("C0001")).toEqual({ zps: "C0001", lvCode: "C00", bezirkCode: null });
  });

  test("unknown parent chain resolves to nulls instead of throwing", () => {
    expect(byZps.get("X9999")).toEqual({ zps: "X9999", lvCode: null, bezirkCode: null });
  });

  test("cycle in bad data terminates", () => {
    const cyclic = parseVerbaende(
      "h\nA00,A,B00,Alpha\nB00,B,A00,Beta\n",
    );
    const out = resolveOrgHierarchy(cyclic, [{ zps: "Z1", parentCode: "A00" }]);
    expect(out[0]).toEqual({ zps: "Z1", lvCode: null, bezirkCode: null });
  });
});

describe("real wertungsportal fixture", () => {
  const zipPath = join(
    __dirname,
    "fixtures",
    "real",
    "wertungsportal",
    "LV-0-dwzliste.zip",
  );

  // Not part of the public repository; dwz-crafted-fixtures.test.ts covers the format.
  test.skipIf(!existsSync(zipPath))("extracts the full DSB tree and resolves C03 → Bezirk Neckar-Fils", async () => {
    const buffer = readFileSync(zipPath);
    const org = await parseOrgStructureFromZip(buffer);
    expect(org).not.toBeNull();
    expect(org!.verbaende.length).toBeGreaterThan(100);

    // Codes must be unique — dwz-zip-import createMany()s them into a table
    // with a unique constraint, and the real export repeats C01–C06 for the
    // Württemberg Kreise.
    const seen = new Set(org!.verbaende.map((v) => v.code));
    expect(seen.size).toBe(org!.verbaende.length);

    const c03 = org!.verbaende.find((v) => v.code === "C03");
    expect(c03?.name).toBe("Bezirk Neckar-Fils");
    expect(c03?.parentCode).toBe("C00");
    expect(org!.verbaende.find((v) => v.code === "C00")?.name).toBe("Württemberg");

    // Every resolved club with a Bezirk must point at a code inside the tree.
    const codes = new Set(org!.verbaende.map((v) => v.code));
    const resolved = org!.clubs.filter((c) => c.bezirkCode !== null);
    expect(resolved.length).toBeGreaterThan(100);
    for (const club of resolved.slice(0, 50)) {
      expect(codes.has(club.bezirkCode!)).toBe(true);
      expect(codes.has(club.lvCode!)).toBe(true);
    }
  });

  test("returns null for a ZIP without verbaende.csv", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("spieler.csv", "header\n");
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    expect(await parseOrgStructureFromZip(buffer)).toBeNull();
  });
});
