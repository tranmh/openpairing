/**
 * The fingerprint of a demo tournament: SHA-256 of its backup JSON
 * (`buildBackupJson`, the export every tournament already has), without the
 * export time. Taken when the load finishes and again before a removal: a
 * tournament whose fingerprint changed was edited by the user, and the
 * removal names it and asks first (docs/plans/offline-single-binary.md,
 * Phase 2c). Reused, not re-invented: the backup carries everything an
 * arbiter can change in a tournament.
 */
import { createHash } from "node:crypto";
import { buildBackupJson } from "@/lib/backup";

/** Tournament id → fingerprint, for the ids that still exist. */
export async function tournamentDigests(ids: readonly string[]): Promise<Map<string, string>> {
  const digests = new Map<string, string>();
  for (const id of ids) {
    const backup = await buildBackupJson(id).catch(() => null);
    if (!backup) continue;
    const { exportedAt: _exportedAt, ...content } = backup as { exportedAt?: unknown } & Record<string, unknown>;
    digests.set(id, createHash("sha256").update(JSON.stringify(content)).digest("hex"));
  }
  return digests;
}
