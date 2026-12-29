/**
 * Restoring a local backup (docs/plans/offline-single-binary.md, Phase 5 A).
 *
 * The page only REQUESTS a restore: it writes `<data>/restore-request.json`
 * naming the backup. The launcher carries it out at its next start, with
 * the lock held and before the server starts — nobody has the database
 * open. Steps, each one durable before the next:
 *
 *   1. verify the backup (every file's hash, the control file);
 *   2. back up the current data (`pre-restore`) — the way back;
 *   3. copy the backup to `<data>/restore-staging/` (hash-checked, fsynced);
 *   4. journal `swapping`;
 *   5. move `db/`, `images/` to `<data>/restore-old/`, then the staged
 *      parts into their place — renames inside one directory;
 *   6. journal `swapped`; remove the request, `restore-old/`, the staging
 *      directory and the journal.
 *
 * Crash safety: `recoverRestore` runs first at every start. Without a
 * journal (crash in 1–3) the staging directory is removed and the request
 * is still there: the restore runs again from the start. With `swapping`
 * the staged copy is complete (the journal was written after it), so the
 * swap is finished forward — each rename done only if not done yet. With
 * `swapped` only the clean-up is left. No step deletes the only copy of
 * anything: the current data is in the `pre-restore` backup before the
 * first rename.
 *
 * A request naming a backup that does not verify is dropped with the reason
 * (the start goes on with the current data). Plain `node:fs`; the launcher
 * bundles it.
 */
import { lstat, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { SCHEMA_HEAD_FILE } from "../schema-head";
import path from "node:path";
import { retryTransient } from "./fs-retry";
import { BACKUP_PARTS, copyBackupTo, createBackup, isBackupId, syncDir, verifyBackup, type BackupManifest } from "./store";

export const RESTORE_REQUEST = "restore-request.json";
const JOURNAL = "restore-journal.json";
const STAGING = "restore-staging";
const OLD = "restore-old";

export interface RestoreRequest {
  backupId: string;
  requestedAt: string;
}

const p = (root: string, name: string) => path.join(/*turbopackIgnore: true*/ root, name);

async function exists(file: string): Promise<boolean> {
  return lstat(file).then(
    () => true,
    () => false,
  );
}

async function writeDurably(file: string, content: string): Promise<void> {
  const tmp = `${file}.tmp`;
  const fh = await open(tmp, "w", 0o600);
  try {
    await fh.writeFile(content);
    await fh.sync();
  } finally {
    await fh.close();
  }
  await retryTransient(() => rename(tmp, file));
  await syncDir(path.dirname(file));
}

export async function readRestoreRequest(root: string): Promise<RestoreRequest | null> {
  try {
    const r = JSON.parse(await readFile(p(root, RESTORE_REQUEST), "utf8")) as RestoreRequest;
    return r && typeof r.backupId === "string" ? r : null;
  } catch {
    return null;
  }
}

/** The page's request (the server writes it; the launcher reads it at the next start). */
export async function requestRestore(root: string, backupId: string, now = new Date()): Promise<RestoreRequest> {
  if (!isBackupId(backupId)) throw new Error("not a backup name");
  const request = { backupId, requestedAt: now.toISOString() };
  await writeDurably(p(root, RESTORE_REQUEST), JSON.stringify(request));
  return request;
}

export async function cancelRestoreRequest(root: string): Promise<void> {
  await rm(p(root, RESTORE_REQUEST), { force: true });
}

type JournalPhase = "swapping" | "swapped";

async function readJournal(root: string): Promise<{ phase: JournalPhase; backupId: string } | null> {
  try {
    return JSON.parse(await readFile(p(root, JOURNAL), "utf8"));
  } catch {
    return null;
  }
}

async function finishSwap(root: string): Promise<void> {
  await mkdir(p(root, OLD), { recursive: true });
  for (const part of BACKUP_PARTS) {
    const live = p(root, part);
    const old = path.join(/*turbopackIgnore: true*/ root, OLD, part);
    const staged = path.join(/*turbopackIgnore: true*/ root, STAGING, part);
    // Forward only, each rename once: the live part out (unless already out), the staged one in.
    if (await exists(staged)) {
      if ((await exists(live)) && !(await exists(old))) await retryTransient(() => rename(live, old));
      if (!(await exists(live))) await retryTransient(() => rename(staged, live));
    }
  }
  await syncDir(root);
}

async function cleanUp(root: string): Promise<void> {
  // After the swap the schema head describes the data that left (Phase 5 D): the server writes it anew after migrating.
  await rm(p(root, SCHEMA_HEAD_FILE), { force: true });
  await rm(p(root, RESTORE_REQUEST), { force: true });
  await rm(p(root, OLD), { recursive: true, force: true });
  await rm(p(root, STAGING), { recursive: true, force: true });
  await rm(p(root, JOURNAL), { force: true });
  await syncDir(root);
}

/** First thing at every start: completes or rolls back an interrupted restore. What it did, or null. */
export async function recoverRestore(root: string, log: (line: string) => void = () => undefined): Promise<"finished" | "cleaned" | "discarded-staging" | null> {
  const journal = await readJournal(root);
  if (journal?.phase === "swapping") {
    log(`restore of ${journal.backupId} was interrupted during the swap: finishing it`);
    await finishSwap(root);
    await writeDurably(p(root, JOURNAL), JSON.stringify({ phase: "swapped", backupId: journal.backupId }));
    await cleanUp(root);
    return "finished";
  }
  if (journal?.phase === "swapped") {
    log(`restore of ${journal.backupId} was interrupted after the swap: cleaning up`);
    await cleanUp(root);
    return "cleaned";
  }
  if (await exists(p(root, STAGING))) {
    log("an interrupted restore left its staging copy (nothing was swapped): removed; the request stays");
    await rm(p(root, STAGING), { recursive: true, force: true });
    return "discarded-staging";
  }
  return null;
}

export type RestoreOutcome =
  | { kind: "none" }
  | { kind: "restored"; backup: BackupManifest; safety: BackupManifest; ms: number }
  | { kind: "refused"; backupId: string; reason: string }
  | { kind: "failed"; backupId: string; reason: string };

/** Whether a restore reached its swap (its journal exists): from then on only `recoverRestore` may go on. */
export async function restoreSwapBegun(root: string): Promise<boolean> {
  return (await readJournal(root)) !== null;
}

export interface RestoreOptions {
  appVersion: string;
  now?: Date;
  log?: (line: string) => void;
  onProgress?: (done: number, total: number) => void;
  /** Test seam: called after each named step (a crash can be simulated by throwing). */
  step?: (name: "verified" | "safety" | "staged" | "journal" | "old-moved" | "swapped") => void | Promise<void>;
}

/** Carries out a pending restore request (the server must not run). */
export async function runPendingRestore(root: string, options: RestoreOptions): Promise<RestoreOutcome> {
  const log = options.log ?? (() => undefined);
  const request = await readRestoreRequest(root);
  if (!request) return { kind: "none" };
  const t0 = Date.now();
  const verified = await verifyBackup(root, request.backupId);
  if (!verified.ok) {
    log(`restore of ${request.backupId} refused: ${verified.reason}`);
    await cancelRestoreRequest(root);
    return { kind: "refused", backupId: request.backupId, reason: verified.reason };
  }
  await options.step?.("verified");
  const safety = await createBackup(root, { kind: "pre-restore", appVersion: options.appVersion, now: options.now, log });
  await options.step?.("safety");
  await rm(p(root, STAGING), { recursive: true, force: true });
  await copyBackupTo(root, verified.manifest, p(root, STAGING), options.onProgress);
  await options.step?.("staged");
  await writeDurably(p(root, JOURNAL), JSON.stringify({ phase: "swapping", backupId: request.backupId }));
  await options.step?.("journal");
  await mkdir(p(root, OLD), { recursive: true });
  for (const part of BACKUP_PARTS) {
    if (await exists(p(root, part))) await retryTransient(() => rename(p(root, part), path.join(/*turbopackIgnore: true*/ root, OLD, part)));
  }
  await options.step?.("old-moved");
  for (const part of BACKUP_PARTS) await retryTransient(() => rename(path.join(/*turbopackIgnore: true*/ root, STAGING, part), p(root, part)));
  await syncDir(root);
  await writeDurably(p(root, JOURNAL), JSON.stringify({ phase: "swapped", backupId: request.backupId }));
  await options.step?.("swapped");
  await cleanUp(root);
  log(`restored backup ${request.backupId} in ${Date.now() - t0} ms (the data before it: backup ${safety.id})`);
  return { kind: "restored", backup: verified.manifest, safety, ms: Date.now() - t0 };
}
