import { cache } from "react";
import { db } from "@/lib/db";

/**
 * Option lists for the DSB organization filters (Verband → Bezirk), built
 * from the `Verband` tree that every DWZ import replaces. Request-cached —
 * several filter bars on one page share a single query (~216 rows).
 *
 * Codes match what the rankings rebuild stamps on `RankingEntry.lvCode` /
 * `bezirkCode`: Landesverbände are the direct children of the "000" root,
 * Bezirke the direct children of a Landesverband.
 */

export interface VerbandOption {
  code: string;
  name: string;
}

export interface VerbandOptions {
  /** Landesverbände (e.g. "C00" Württemberg), name-sorted. */
  verbaende: VerbandOption[];
  /** Bezirke per Landesverband code (e.g. "C00" → [{code:"C03",…}, …]). */
  bezirkeByVerband: Record<string, VerbandOption[]>;
}

const ROOT_CODE = "000";
const COLLATOR = new Intl.Collator("de", { sensitivity: "base" });

export const loadVerbandOptions = cache(async (): Promise<VerbandOptions> => {
  const rows = await db.verband.findMany({
    select: { code: true, parentCode: true, name: true },
  });

  const lvCodes = new Set(
    rows.filter((r) => r.parentCode === ROOT_CODE).map((r) => r.code),
  );

  const verbaende = rows
    .filter((r) => r.parentCode === ROOT_CODE)
    .map((r) => ({ code: r.code, name: r.name }))
    .sort((a, b) => COLLATOR.compare(a.name, b.name));

  const bezirkeByVerband: Record<string, VerbandOption[]> = {};
  for (const row of rows) {
    if (row.parentCode && lvCodes.has(row.parentCode)) {
      (bezirkeByVerband[row.parentCode] ??= []).push({
        code: row.code,
        name: row.name,
      });
    }
  }
  for (const list of Object.values(bezirkeByVerband)) {
    list.sort((a, b) => COLLATOR.compare(a.name, b.name));
  }

  return { verbaende, bezirkeByVerband };
});

/** Shared Zod-ready shape guard for lv/bezirk query params. */
export const ORG_CODE_REGEX = /^[A-Za-z0-9]{1,8}$/;
