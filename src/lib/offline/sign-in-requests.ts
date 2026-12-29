/**
 * A fresh owner sign-in link while the server runs (docs/plans/offline-single-binary.md,
 * Phase 2, finding 25): the arbiter closed the browser tab and starts the
 * binary again (or presses Enter in its window) — the running launcher asks
 * its server over the IPC channel (`{ type: "sign-in-link", id }`), and this
 * handler mints a link through `sign-in-link.ts` and hands it over through
 * `handoff.ts` (`sign-in-link.<id>` in the data directory; empty when none
 * could be made). The protocol and its trust boundary: `handoff.ts`.
 *
 * Requests are served one after another (each mint reads and deletes tokens).
 */
import { isSignInLinkRequestMessage } from "./handoff";

/** Earlier links younger than this stay valid when a new one is minted (two second starts at once). */
export const KEEP_RECENT_LINKS_MS = 60_000;

export interface SignInRequestDeps {
  on(handler: (message: unknown) => void): void;
  mint(): Promise<string | null>;
  write(id: string, url: string | null): void;
  log(message: string): void;
}

/** Registers the handler; returns a promise of the work queued so far (tests). */
export function installSignInLinkRequests(deps: SignInRequestDeps): () => Promise<void> {
  let queue: Promise<void> = Promise.resolve();
  deps.on((message) => {
    if (!isSignInLinkRequestMessage(message)) return;
    const { id } = message;
    queue = queue.then(async () => {
      let url: string | null = null;
      try {
        url = await deps.mint();
      } catch (err) {
        deps.log(`[offline] a new sign-in link could not be made: ${err instanceof Error ? err.message : String(err)}`);
      }
      try {
        deps.write(id, url);
        deps.log(url ? "[offline] a new one-time sign-in link was handed to the launcher" : "[offline] no new sign-in link could be made");
      } catch (err) {
        deps.log(`[offline] the new sign-in link could not be handed over: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  });
  return () => queue;
}
