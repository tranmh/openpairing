import { db } from "@/lib/db";
import { insertEntriesInBatches } from "./batch-insert";
import type { RatingListType } from "@/generated/prisma/client";
import type { ParsedRatingEntry } from "./fide-parser";
import type { DwzParsedEntry } from "./dwz-parser";

type Entry = ParsedRatingEntry | DwzParsedEntry;

/**
 * Replace-or-resume upsert for a rating list — used by the manual upload
 * routes (FIDE-by-URL, FIDE-by-file, NATIONAL-by-file).
 *
 *   - existing complete (playerCount > 0):
 *       Atomic-swap replace. The old row stays visible to search while the
 *       new row is created (playerCount=0, invisible) and populated. Once
 *       the new row's playerCount is bumped above 0 (visible), THEN the old
 *       row is deleted. There is no window where users see zero results.
 *   - existing partial (playerCount == 0):
 *       Resume into the existing row. insertEntriesInBatches is idempotent
 *       (partial unique indexes + skipDuplicates), so only the rows missing
 *       from the prior partial run actually land.
 *   - no existing row:
 *       Create new (playerCount=0), insert, mark visible.
 *
 * Null validityPeriod (period not detectable from the upload):
 *   - FIDE types: keep-newest. Older null-period lists of the same type are
 *     deleted after the new one is visible — otherwise every such upload
 *     appended one more indistinguishable "FIDE Blitz" row to the arbiter's
 *     update-ratings dropdown, forever.
 *   - NATIONAL: accumulate. Several custom lists side by side (different
 *     leagues/clubs) are a legitimate use, and there is no name column to
 *     tell them apart from a re-upload.
 */
export async function upsertRatingList(opts: {
  type: RatingListType;
  validityPeriod: string | null;
  entries: Entry[];
}) {
  const { type, validityPeriod, entries } = opts;

  let oldIdToDelete: string | null = null;
  let target: { id: string };

  if (validityPeriod) {
    const existing = await db.ratingList.findFirst({
      where: { type, validityPeriod },
    });
    if (existing && existing.playerCount > 0) {
      // Defer the delete until after the new row is fully populated and
      // visible — atomic swap.
      oldIdToDelete = existing.id;
      target = await db.ratingList.create({
        data: { type, validityPeriod, playerCount: 0 },
      });
    } else if (existing) {
      target = existing;
    } else {
      target = await db.ratingList.create({
        data: { type, validityPeriod, playerCount: 0 },
      });
    }
  } else {
    target = await db.ratingList.create({
      data: { type, validityPeriod, playerCount: 0 },
    });
  }

  await insertEntriesInBatches(target.id, entries);

  const finalList = await db.ratingList.update({
    where: { id: target.id },
    data: { playerCount: entries.length },
  });

  if (oldIdToDelete) {
    await db.ratingList.delete({ where: { id: oldIdToDelete } });
  }

  if (!validityPeriod && type !== "NATIONAL") {
    // Keep-newest for null-period FIDE imports (see the doc comment above).
    // Runs after the new row became visible — atomic swap, like the
    // period-carrying branch.
    await db.ratingList.deleteMany({
      where: { type, validityPeriod: null, id: { not: target.id } },
    });
  }

  return finalList;
}
