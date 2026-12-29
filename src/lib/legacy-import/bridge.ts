/**
 * Legacy-PKZ → modern-subject-key bridge (WP2 correction, found during the
 * 2026-08-02 real-dump rehearsal).
 *
 * The legacy MVDSB world keys players by PKZ (e.g. "10001782"); the modern
 * Wertungsportal sync keys the same players by its own member id (e.g.
 * "NU3982503" — `RatingListEntry.pkz`, flowing into `RankingEntry.pkz` and
 * every chart/percentile/milestone `subjectKey`). The two id spaces do not
 * overlap at all, so flattened legacy history written under raw PKZ never
 * attaches to a modern profile.
 *
 * The only reliable join is the ZPS club number: an OPEN legacy membership's
 * `clubVkz-spielernummer` equals the modern `nationalId`. Closed memberships
 * must not bridge — their Spielernummer may since have been reassigned.
 * Multi-club players can bridge through several memberships; the latest `von`
 * wins, then the smallest modern key, so re-runs are deterministic.
 *
 * Coverage on the 2026-08-02 dump: 95,309 of ~95.5k active players bridge
 * (99.8%); 8 ambiguous; the ~200k historic-only players keep their legacy
 * PKZ as subjectKey (their history stays reachable via the DWZ archive, and
 * no modern profile exists to attach it to).
 */

export interface LegacyKeyBridge {
  /** legacy PKZ → modern subject key. Unbridged PKZ are absent. */
  map: Map<string, string>;
  /** Number of legacy PKZ that bridged. */
  bridged: number;
  /** Legacy PKZ that matched more than one modern key (resolved by rule). */
  ambiguous: number;
}

interface BridgeRow {
  legacy: string;
  modern: string;
  von: Date | null;
}

/** Minimal query surface — satisfied by `pg.Client`. */
export interface BridgeQueryable {
  query(text: string): Promise<{ rows: BridgeRow[] }>;
}

export async function buildLegacyKeyBridge(
  client: BridgeQueryable,
): Promise<LegacyKeyBridge> {
  const { rows } = await client.query(
    `SELECT lm."pkz" AS legacy, rle."pkz" AS modern, max(lm."von") AS von
       FROM "LegacyMembership" lm
       JOIN (SELECT DISTINCT "nationalId", "pkz"
               FROM "RatingListEntry"
              WHERE "pkz" IS NOT NULL AND "nationalId" IS NOT NULL) rle
         ON rle."nationalId" = lm."clubVkz" || '-' || lm."spielernummer"
      WHERE lm."bis" IS NULL AND lm."spielernummer" IS NOT NULL
      GROUP BY 1, 2`,
  );

  const candidates = new Map<string, BridgeRow[]>();
  for (const row of rows) {
    const list = candidates.get(row.legacy);
    if (list) list.push(row);
    else candidates.set(row.legacy, [row]);
  }

  const map = new Map<string, string>();
  let ambiguous = 0;
  for (const [legacy, list] of candidates) {
    if (list.length > 1) {
      ambiguous++;
      list.sort((a, b) => {
        const av = a.von?.getTime() ?? -Infinity;
        const bv = b.von?.getTime() ?? -Infinity;
        if (av !== bv) return bv - av; // latest von first
        return a.modern < b.modern ? -1 : 1; // then smallest modern key
      });
    }
    map.set(legacy, list[0].modern);
  }

  return { map, bridged: map.size, ambiguous };
}
