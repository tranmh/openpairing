/**
 * Asking the running instance for a new one-time sign-in link
 * (docs/plans/offline-single-binary.md, Phase 2, finding 25). The protocol,
 * its trust boundary (who can write the data directory) and its file names
 * are in `src/lib/offline/handoff.ts`; this is the launcher's half:
 *
 * - `requestSignInLink`: the asker (a second start; the first launcher's
 *   "press Enter") writes `sign-in-requests/<id>.req` and waits for
 *   `sign-in-link.<id>`.
 * - `claimSignInRequests`: the running launcher, polling, takes each request
 *   (deletes it first — one request, one link), drops one older than
 *   `SIGN_IN_REQUEST_TTL_MS` (its asker was killed: no link is made for
 *   nobody) and returns the ids to forward to its server.
 * - `PickupSweeper`: deletes an answer nobody took within
 *   `SIGN_IN_LINK_PICKUP_MS`.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  isSignInRequestId,
  requestedSignInLinkFile,
  SIGN_IN_LINK_PICKUP_MS,
  SIGN_IN_REQUEST_TTL_MS,
  signInRequestsDir,
  takeRequestedSignInLink,
} from "../../src/lib/offline/handoff";

const REQUEST_SUFFIX = ".req";

/** Writes a request (atomically: a temporary name, then renamed). Returns its id. */
export function writeSignInRequest(dataDir: string): string {
  const id = randomBytes(16).toString("hex");
  const dir = signInRequestsDir(dataDir);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}${REQUEST_SUFFIX}`);
  writeFileSync(`${file}.tmp`, String(process.pid), { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
  return id;
}

/**
 * Asks for a link and waits for it: the link, or null (none could be made,
 * or no answer within `timeoutMs`). A request left unanswered is withdrawn.
 */
export async function requestSignInLink(dataDir: string, { timeoutMs = 20_000, intervalMs = 100 } = {}): Promise<string | null> {
  const id = writeSignInRequest(dataDir);
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const answer = takeRequestedSignInLink(dataDir, id);
    if (answer !== undefined) return answer;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  rmSync(path.join(signInRequestsDir(dataDir), `${id}${REQUEST_SUFFIX}`), { force: true });
  // answered just now, after all? take it, so no link lies around
  return takeRequestedSignInLink(dataDir, id) ?? null;
}

/** Takes the pending requests: deleted at once; only those younger than the TTL are returned. */
export function claimSignInRequests(dataDir: string, now = Date.now(), ttlMs = SIGN_IN_REQUEST_TTL_MS): string[] {
  const dir = signInRequestsDir(dataDir);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const ids: string[] = [];
  for (const name of names.sort()) {
    const file = path.join(dir, name);
    if (!name.endsWith(REQUEST_SUFFIX)) {
      // a temporary file of a writer killed half-way
      try {
        if (now - statSync(file).mtimeMs > ttlMs) rmSync(file, { force: true });
      } catch {
        // gone
      }
      continue;
    }
    const id = name.slice(0, -REQUEST_SUFFIX.length);
    let age: number;
    try {
      age = now - statSync(file).mtimeMs;
      rmSync(file);
    } catch {
      continue; // taken meanwhile
    }
    if (isSignInRequestId(id) && age <= ttlMs) ids.push(id);
  }
  return ids;
}

/** Deletes answers that were not taken in time. */
export class PickupSweeper {
  private readonly due = new Map<string, number>();

  constructor(
    private readonly dataDir: string,
    private readonly pickupMs = SIGN_IN_LINK_PICKUP_MS,
  ) {}

  /** A request was forwarded at `now`. */
  track(id: string, now = Date.now()): void {
    this.due.set(id, now + this.pickupMs);
  }

  /** Removes the overdue answers; returns their ids. */
  sweep(now = Date.now()): string[] {
    const removed: string[] = [];
    for (const [id, at] of this.due) {
      if (now < at) continue;
      this.due.delete(id);
      try {
        rmSync(requestedSignInLinkFile(this.dataDir, id));
        removed.push(id);
      } catch {
        // taken: fine
      }
    }
    return removed;
  }
}
