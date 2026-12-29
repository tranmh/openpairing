/**
 * Push notifications of a round (docs/plans/web-push-notifications.md §2–3),
 * called fire-and-forget after the round's transaction commits.
 *
 * Nothing is sent unless push is configured, the tournament is PUBLISHED and
 * is not a test copy (the `PUBLISHED_TOURNAMENT_WHERE` rule of the public
 * pages), and the round holds games (a PENDING placeholder does not).
 *
 * A deleted round (`withdrawn`) is gone by the time the delete commits, so
 * the caller prepares the messages before the delete and sends them after:
 * `prepareRoundPush` + `sendPrepared`. `notifyRoundPush` does both at once.
 */
import { pushEnabled } from "./config";
import {
  composeRoundMessages,
  type PushFollowView,
  type PushKind,
  type PushMessage,
  type PushRoundView,
} from "./compose";
import { loadPushFollows, loadPushRoundView } from "./load-round-view";
import { sendPushMessages, type SendPushDeps, type SendPushSummary } from "./send";

const EMPTY_SUMMARY: SendPushSummary = { sent: 0, failed: 0, removed: 0 };

/**
 * A round past the gates (push configured, tournament PUBLISHED, no test
 * copy) with its tournament's follows. `view` is null for a PENDING round
 * (no games yet); the follows are then not read. Null when a gate refuses
 * or the round does not exist. Reads only.
 */
export async function loadGatedPushRound(
  roundId: string,
): Promise<{ tournamentId: string; roundNumber: number; view: PushRoundView | null; follows: PushFollowView[] } | null> {
  if (!pushEnabled()) return null;
  const loaded = await loadPushRoundView(roundId);
  if (!loaded) return null;
  if (loaded.visibility !== "PUBLISHED" || loaded.isTestCopy) return null;
  const { tournament, roundNumber } = loaded.view;
  if (loaded.status === "PENDING") return { tournamentId: tournament.id, roundNumber, view: null, follows: [] };
  const follows = await loadPushFollows(tournament.id);
  return { tournamentId: tournament.id, roundNumber, view: loaded.view, follows };
}

/** The messages a round's followers get, or none when a gate refuses. Reads only. */
export async function prepareRoundPush(roundId: string, kind: PushKind): Promise<PushMessage[]> {
  const gated = await loadGatedPushRound(roundId);
  if (!gated?.view || gated.follows.length === 0) return [];
  return composeRoundMessages(gated.view, gated.follows, kind);
}

/** Sends messages from `prepareRoundPush` (e.g. after the round's delete committed). */
export async function sendPrepared(
  messages: readonly PushMessage[],
  deps: SendPushDeps = {},
): Promise<SendPushSummary> {
  if (messages.length === 0) return { ...EMPTY_SUMMARY };
  return sendPushMessages(messages, deps);
}

/** Prepares and sends a round's push notifications. */
export async function notifyRoundPush(
  roundId: string,
  kind: PushKind,
  deps: SendPushDeps = {},
): Promise<SendPushSummary> {
  return sendPrepared(await prepareRoundPush(roundId, kind), deps);
}
