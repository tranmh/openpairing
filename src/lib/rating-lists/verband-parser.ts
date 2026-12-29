import JSZip from "jszip";
import { parseQuotedCsvLine } from "@/lib/parsers/csv-line";

/**
 * DSB organization hierarchy from the DWZ export ZIP.
 *
 * Both DWZ sources (legacy CSV download and Wertungsportal REST) ship the
 * same two sidecar files next to spieler.csv:
 *
 *   - verbaende.csv — `Verbandnummer,Landesverband,UebergeordneterVerband,
 *     Verbandname` (~216 rows): the full organization tree with names, e.g.
 *     `000,0,,Deutschland` / `C00,C,000,Württemberg` /
 *     `C03,C,C00,Bezirk Neckar-Fils` / `211,2,210,Mittelfranken-Mitte`.
 *     The tree is NOT uniformly two levels deep (Bayern has LV → Bezirk →
 *     Kreis).
 *   - vereine.csv — `ZPS-Nummer,Landesverband,UebergeordneterVerband,
 *     Vereinsname` (~2400 rows): each club's direct parent organization.
 *
 * Until now both org columns were parsed and dropped (parseVereine keeps
 * only ZPS → name). This module keeps them and resolves each club's
 * canonical Landesverband (depth-1 ancestor, parent = root) and Bezirk
 * (depth-2 ancestor) entity codes, so downstream filters don't have to walk
 * the tree per query.
 */

export interface VerbandRow {
  /** Verbandnummer, e.g. "000", "C00", "C03", "210". */
  code: string;
  /** Short Landesverband token from the export, e.g. "0", "C", "2". */
  lvCode: string;
  /** Parent Verbandnummer; null for the root. */
  parentCode: string | null;
  name: string;
}

export interface VereinOrgRow {
  zps: string;
  /** The club's DIRECT parent organization (Bezirk or Kreis or LV). */
  parentCode: string | null;
}

export interface ResolvedClubOrg {
  zps: string;
  /** Depth-1 ancestor (child of the root), e.g. "C00" = Württemberg. */
  lvCode: string | null;
  /** Depth-2 ancestor, e.g. "C03" = Bezirk Neckar-Fils; null when the club
   *  hangs directly under the Landesverband. */
  bezirkCode: string | null;
}

const ROOT_CODE = "000";

/**
 * Parse verbaende.csv (header + data rows).
 *
 * Codes are deduplicated: real exports reuse a Bezirk's Verbandnummer for its
 * Kreise, parented to themselves (`C01,C,C00,Bezirk Oberschwaben` followed by
 * `C01,C,C01,Kreis Oberschwaben Nord/Süd`). Downstream the rows land in a
 * table with a unique `code` and feed parent-chain walks, so per code we keep
 * the one non-self-referencing row — the entity the tree can actually reach.
 */
export function parseVerbaende(content: string): VerbandRow[] {
  const rows: VerbandRow[] = [];
  const indexByCode = new Map<string, number>();
  const lines = content.split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const fields = parseQuotedCsvLine(line);
    if (fields.length < 4) continue;
    const code = fields[0].trim();
    const name = fields[3].trim();
    if (!code || !name) continue;
    const row: VerbandRow = {
      code,
      lvCode: fields[1].trim(),
      parentCode: fields[2].trim() || null,
      name,
    };
    const existingIndex = indexByCode.get(code);
    if (existingIndex === undefined) {
      indexByCode.set(code, rows.length);
      rows.push(row);
    } else if (
      rows[existingIndex].parentCode === code &&
      row.parentCode !== code
    ) {
      rows[existingIndex] = row;
    }
  }
  return rows;
}

/** Parse vereine.csv keeping the org column (col 2) that parseVereine drops. */
export function parseVereineOrg(content: string): VereinOrgRow[] {
  const rows: VereinOrgRow[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const fields = parseQuotedCsvLine(line);
    if (fields.length < 4) continue;
    const zps = fields[0].trim();
    if (!zps) continue;
    rows.push({ zps, parentCode: fields[2].trim() || null });
  }
  return rows;
}

/**
 * Resolve each club's Landesverband + Bezirk entity codes by walking its
 * parent chain up to the root. Cycle-safe (bad data terminates the walk);
 * unknown parents resolve to nulls rather than throwing.
 */
export function resolveOrgHierarchy(
  verbaende: VerbandRow[],
  vereine: VereinOrgRow[],
): ResolvedClubOrg[] {
  const byCode = new Map(verbaende.map((v) => [v.code, v]));

  function chainToRoot(startCode: string | null): string[] {
    // Returns [start, parent, ..., <child of root>] — root itself excluded.
    const chain: string[] = [];
    const seen = new Set<string>();
    let code = startCode;
    while (code && code !== ROOT_CODE && !seen.has(code)) {
      seen.add(code);
      const node = byCode.get(code);
      if (!node) break;
      chain.push(code);
      code = node.parentCode;
    }
    // Only chains that actually reached the root are trustworthy.
    return code === ROOT_CODE ? chain : [];
  }

  return vereine.map(({ zps, parentCode }) => {
    const chain = chainToRoot(parentCode);
    if (chain.length === 0) return { zps, lvCode: null, bezirkCode: null };
    // chain is club-side-first: [Kreis?, Bezirk?, LV]. LV = last element,
    // Bezirk = the element just below the LV (if any).
    const lvCode = chain[chain.length - 1];
    const bezirkCode = chain.length >= 2 ? chain[chain.length - 2] : null;
    return { zps, lvCode, bezirkCode };
  });
}

function findFile(zip: JSZip, name: string): JSZip.JSZipObject | null {
  const key = Object.keys(zip.files).find(
    (k) => k.toLowerCase().endsWith(name.toLowerCase()) && !zip.files[k].dir,
  );
  return key ? zip.files[key] : null;
}

export interface OrgStructure {
  verbaende: VerbandRow[];
  clubs: ResolvedClubOrg[];
}

/**
 * Extract the full organization structure from a DSB DWZ ZIP buffer. Both
 * files are tiny (~80 KB + ~10 KB), so plain buffered decode is fine.
 * Returns null when the ZIP carries no verbaende.csv (crafted/partial
 * archives) — callers then skip the org refresh instead of wiping it.
 */
export async function parseOrgStructureFromZip(
  buffer: Buffer,
): Promise<OrgStructure | null> {
  const zip = await JSZip.loadAsync(buffer);
  const verbaendeFile = findFile(zip, "verbaende.csv");
  const vereineFile = findFile(zip, "vereine.csv");
  if (!verbaendeFile || !vereineFile) return null;

  const decoder = new TextDecoder("windows-1252");
  const verbaende = parseVerbaende(
    decoder.decode(await verbaendeFile.async("uint8array")),
  );
  const vereine = parseVereineOrg(
    decoder.decode(await vereineFile.async("uint8array")),
  );
  if (verbaende.length === 0) return null;

  return { verbaende, clubs: resolveOrgHierarchy(verbaende, vereine) };
}
