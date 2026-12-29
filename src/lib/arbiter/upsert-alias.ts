import { db } from "@/lib/db";
import { legacyArbiterKey, normalizeArbiterName } from "@/lib/arbiter/normalize";

/**
 * Idempotently records the chiefArbiter raw string in an ArbiterAlias row.
 *
 * - No-op for empty / whitespace-only inputs and names without any letter
 *   or digit (normalizeArbiterName returns "" — we don't create rows we can
 *   never look up).
 * - A row the D5.8 migration left under its old key (a conflict of two
 *   claims) that already holds `raw` is that arbiter: returned unchanged,
 *   checked before the row under the new key.
 * - Creates a fresh row if no alias for the normalised key exists.
 * - Otherwise appends `raw` to `rawNames` if not already present.
 *
 * Returns the alias row, or null when input was unsuitable.
 */
export async function upsertArbiterAlias(raw: string | null | undefined) {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalised = normalizeArbiterName(trimmed);
  if (!normalised) return null;

  // A row left under its old key that holds exactly this raw name comes
  // first: after a migration conflict the new key can belong to another
  // user's row, and appending the name there would show its tournaments on
  // both profiles (review R1, finding 3).
  const legacy = await findAliasByLegacyKey(trimmed, normalised);
  if (legacy) return db.arbiterAlias.findUnique({ where: { id: legacy.id } });

  const existing = await db.arbiterAlias.findUnique({
    where: { normalizedName: normalised },
    select: { id: true, rawNames: true, userId: true },
  });

  if (!existing) {
    return db.arbiterAlias.create({
      data: {
        normalizedName: normalised,
        rawNames: [trimmed],
      },
    });
  }

  if (!existing.rawNames.includes(trimmed)) {
    return db.arbiterAlias.update({
      where: { id: existing.id },
      data: { rawNames: { push: trimmed } },
    });
  }

  return db.arbiterAlias.findUnique({ where: { id: existing.id } });
}

/**
 * The row the D5.8 migration left under the pre-D5.8 key of `trimmed`
 * (it would have merged rows two different users had claimed), found only
 * if it holds exactly this raw name — never a row another name happens to
 * share the old key with. Null when the old key equals the new one.
 */
export async function findAliasByLegacyKey(
  trimmed: string,
  normalised: string,
): Promise<{ id: string } | null> {
  const legacy = legacyArbiterKey(trimmed);
  if (!legacy || legacy === normalised) return null;
  return db.arbiterAlias.findFirst({
    where: { normalizedName: legacy, rawNames: { has: trimmed } },
    select: { id: true },
  });
}
