/**
 * Which local backups stay (docs/plans/offline-single-binary.md, Phase 5 A).
 * Pure.
 *
 * Rule: the newest `keepLast` backups, plus the newest backup of each of the
 * last `keepDays` days (UTC dates), plus the newest `pre-restore` backup
 * (the data a restore replaced: the way back from a wrong restore), plus a
 * backup a pending restore names. Everything else goes, oldest first.
 *
 * Why (measured, see the plan's "Phase 5 result"): a backup hard-links every
 * file unchanged since the backup before it, so ten backups of a data
 * directory with a 1 M-row rating list cost far less than ten copies; a club
 * that plays one evening a week keeps its last five evenings and every day
 * of the last two weeks — enough to go back past an evening that went wrong,
 * not so much that a laptop's disk fills.
 */

export interface RetentionPolicy {
  keepLast: number;
  keepDays: number;
}

export const DEFAULT_RETENTION: RetentionPolicy = { keepLast: 5, keepDays: 14 };

export interface RetainedBackup {
  id: string;
  kind: string;
  createdAt: string;
}

const DAY_MS = 86_400_000;

/** The ids to delete (the rest is kept). */
export function backupsToDelete(backups: readonly RetainedBackup[], now: Date, policy: RetentionPolicy = DEFAULT_RETENTION, protectedIds: ReadonlySet<string> = new Set()): string[] {
  const newestFirst = [...backups].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1));
  const keep = new Set<string>(protectedIds);
  newestFirst.slice(0, Math.max(1, policy.keepLast)).forEach((b) => keep.add(b.id));
  const seenDays = new Set<string>();
  const oldest = now.getTime() - policy.keepDays * DAY_MS;
  for (const b of newestFirst) {
    const t = Date.parse(b.createdAt);
    if (!(t >= oldest)) continue;
    const day = b.createdAt.slice(0, 10);
    if (seenDays.has(day)) continue;
    seenDays.add(day);
    keep.add(b.id);
  }
  const preRestore = newestFirst.find((b) => b.kind === "pre-restore");
  if (preRestore) keep.add(preRestore.id);
  return newestFirst.filter((b) => !keep.has(b.id)).map((b) => b.id).reverse();
}
