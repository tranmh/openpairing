import { db } from "@/lib/db";
import type { ParsedRatingEntry } from "./fide-parser";
import type { DwzParsedEntry } from "./dwz-parser";

const BATCH_SIZE = 1000;

export async function insertEntriesInBatches(
  ratingListId: string,
  entries: (ParsedRatingEntry | DwzParsedEntry)[],
) {
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const batch = entries.slice(i, i + BATCH_SIZE);
    await db.ratingListEntry.createMany({
      data: batch.map((entry) => {
        // `inactive` is FIDE-parser metadata (<flag>i|wi</flag>), not a
        // RatingListEntry column — forwarding it makes Prisma reject the
        // whole createMany with "Unknown argument `inactive`" (this broke
        // the manual FIDE upload route). Strip it and fold it into
        // membershipActive exactly like the sync pipeline (fide-sync.ts);
        // DWZ entries carry an explicit membershipActive that wins.
        const { inactive, ...columns } = entry as ParsedRatingEntry;
        return {
          ...columns,
          pkz: "pkz" in entry ? entry.pkz : undefined,
          dwzIndex: "dwzIndex" in entry ? entry.dwzIndex : undefined,
          membershipActive:
            "membershipActive" in entry
              ? entry.membershipActive
              : inactive === undefined
                ? undefined
                : !inactive,
          ratingListId,
        };
      }),
      // Idempotent on retry without collapsing a DSB player's multiple club
      // memberships: partial unique indexes on the per-(player, club) membership
      // keys — (ratingListId, nationalId NOT LIKE '%-0') for DWZ rows and
      // (ratingListId, fideId WHERE nationalId IS NULL) for FIDE rows — skip
      // rows a prior partially-completed run already inserted. pkz (the lifetime
      // person id) is NOT a dedup key, so a Zweitmitglied keeps one row per club.
      // Migrations: 20260425151452_add_rating_list_entry_unique_keys,
      //             20260628200937_allow_multi_club_rating_list_entries
      skipDuplicates: true,
    });
  }
}
