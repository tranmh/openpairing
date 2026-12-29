/**
 * Push notifications of an edited or deleted round
 * (docs/plans/web-push-notifications.md §3).
 *
 * An edit (regenerate, pairing editor, colour swap, lineup) does not notify
 * every follower again: the route snapshots what the round would send as
 * `paired` before its write (`snapshotRoundPush`), and after the commit
 * `fireRoundChanged` sends only the difference (`diffRoundPush`):
 * - a target whose notification would read the same gets nothing;
 * - a target whose pairing differs (by ids: board, colour, opponent or
 *   match) gets the `changed.*` wording; a corrected name or rating alone
 *   sends nothing;
 * - a target no longer in the round gets `changed.removed` under the same tag,
 *   so it replaces the stale notification on the device;
 * - a target new in the round gets the plain `paired.*` message;
 * - a whole-tournament follow gets `changed.tournament` only when a pairing
 *   of the round changed and that device gets no target message — also when
 *   every pairing was removed from a round that still exists.
 *
 * Messages are matched by subscription and tag; the tag is built from the
 * tournament id and the round number, so the diff also holds across a round
 * deleted and created again under a new id.
 *
 * A deleted round: `snapshotRoundWithdrawal` before the delete,
 * `fireRoundWithdrawn` after it committed.
 *
 * Nothing here throws into the caller: a failed snapshot means no push, never
 * a failed write.
 */
import { db } from "@/lib/db";
import { pushEnabled } from "./config";
import {
  composeMatchResultMessages,
  composeRescheduledMessages,
  composeRoundRescheduledMessages,
  composeRoundMessages,
  type PushMessage,
  type PushMessageKey,
  type PushRoundView,
} from "./compose";
import { loadGatedPushRound, prepareRoundPush, sendPrepared } from "./notify-round";
import type { SendPushDeps } from "./send";

/** A round's push state: its games and the messages it would send as `paired`. */
export interface RoundPushState {
  /** Null for a round without games (PENDING). */
  view: PushRoundView | null;
  messages: PushMessage[];
}

/** `snapshotRoundPush`'s result: the state before an edit. */
export interface RoundPushSnapshot extends RoundPushState {
  tournamentId: string;
  roundNumber: number;
}

const CHANGED_KEY: Partial<Record<PushMessageKey, PushMessageKey>> = {
  "paired.game": "changed.game",
  "paired.bye": "changed.bye",
  "paired.teamMatch": "changed.teamMatch",
  "paired.teamMatchBoard": "changed.teamMatchBoard",
  "paired.teamBye": "changed.teamBye",
  "paired.tournament": "changed.tournament",
};

/** The whole-tournament message of a device (`t:…:r:<n>:all`). */
function isTournamentMessage(message: PushMessage): boolean {
  return message.tag.endsWith(":all");
}

function messageId(message: PushMessage): string {
  return `${message.subscriptionId}\n${message.tag}`;
}

/** The followed player's / team's id: the last part of the tag (`t:…:r:<n>:<targetId>`). */
function tagTarget(message: PushMessage): string {
  return message.tag.slice(message.tag.lastIndexOf(":") + 1);
}

/**
 * Where the target sits in the round, by ids only: its game (board, white,
 * black), its team match (match, home, away) and, for a player of a team, the
 * board and colour seating them. Null when the view does not seat it (a team player not
 * in the lineup yet). Names and ratings are left out on purpose.
 */
function targetSeat(view: PushRoundView | null, targetId: string): string | null {
  if (!view) return null;
  const seats: unknown[] = [];
  for (const p of view.pairings) {
    if (p.white.id === targetId || p.black?.id === targetId) seats.push([p.boardNumber, p.white.id, p.black?.id ?? null]);
  }
  for (const m of view.teamMatches) {
    const match = [m.matchNumber, m.home.id, m.away?.id ?? null];
    if (m.home.id === targetId || m.away?.id === targetId) seats.push(match);
    for (const b of m.boards) {
      // A board message names the match, the board and the colour, not the
      // opponent: a new opponent on the same board and colour reads the same.
      if (b.whitePlayerId === targetId) seats.push([...match, b.boardNumber, "white"]);
      if (b.blackPlayerId === targetId) seats.push([...match, b.boardNumber, "black"]);
    }
  }
  return seats.length > 0 ? JSON.stringify(seats) : null;
}

/**
 * Whether the target's pairing is the same: the same message variant and
 * colour and — by ids — the same board and opponent (or match). A corrected
 * name or a changed rating of the opponent is no pairing change and sends
 * nothing (the follower would get "changed" for a game that did not change).
 * A target the views do not seat (a team player outside the lineup) falls back
 * to comparing what the device would read.
 */
function sameContent(
  a: PushMessage,
  b: PushMessage,
  beforeView: PushRoundView | null,
  afterView: PushRoundView | null,
): boolean {
  if (a.messageKey !== b.messageKey || a.colour !== b.colour) return false;
  const target = tagTarget(b);
  const seatBefore = targetSeat(beforeView, target);
  const seatAfter = targetSeat(afterView, target);
  if (seatBefore !== null && seatAfter !== null) return seatBefore === seatAfter;
  return a.player === b.player && JSON.stringify(a.params) === JSON.stringify(b.params);
}

/** Who plays whom on which board — names and ratings left out. */
function pairingSignature(view: PushRoundView | null): string {
  if (!view) return "[[],[]]";
  return JSON.stringify([
    view.pairings.map((p) => [p.boardNumber, p.white.id, p.black?.id ?? null]),
    view.teamMatches.map((m) => [
      m.matchNumber,
      m.home.id,
      m.away?.id ?? null,
      m.boards.map((b) => [b.boardNumber, b.whitePlayerId, b.blackPlayerId]),
    ]),
  ]);
}

function hasGames(view: PushRoundView | null): boolean {
  return view !== null && (view.pairings.length > 0 || view.teamMatches.length > 0);
}

/** The messages an edit sends: the difference between the two `paired` states. Pure. */
export function diffRoundPush(before: RoundPushState, after: RoundPushState): PushMessage[] {
  const previous = new Map<string, PushMessage>();
  for (const message of before.messages) {
    if (!isTournamentMessage(message)) previous.set(messageId(message), message);
  }

  const out: PushMessage[] = [];
  const present = new Set<string>();
  for (const message of after.messages) {
    if (isTournamentMessage(message)) continue;
    const id = messageId(message);
    present.add(id);
    const earlier = previous.get(id);
    if (!earlier) {
      out.push(message);
    } else if (!sameContent(earlier, message, before.view, after.view)) {
      out.push({ ...message, messageKey: CHANGED_KEY[message.messageKey] ?? message.messageKey });
    }
  }

  for (const [id, earlier] of previous) {
    if (present.has(id)) continue;
    out.push({
      subscriptionId: earlier.subscriptionId,
      locale: earlier.locale,
      messageKey: "changed.removed",
      params: {},
      roundLabel: earlier.roundLabel,
      ...(earlier.player ? { player: earlier.player } : {}),
      title: earlier.title,
      url: earlier.url,
      tag: earlier.tag,
    });
  }

  if (pairingSignature(before.view) !== pairingSignature(after.view)) {
    const reached = new Set(out.map((m) => m.subscriptionId));
    // A round that had no games before is paired now, not changed.
    const key: PushMessageKey = hasGames(before.view) ? "changed.tournament" : "paired.tournament";
    // A round emptied of every pairing (the round itself still exists)
    // composes no message: the whole-tournament followers are told from the
    // messages they had, under the same tag, that its pairings changed.
    const tournamentMessages = hasGames(after.view) ? after.messages : before.messages;
    for (const message of tournamentMessages) {
      if (isTournamentMessage(message) && !reached.has(message.subscriptionId)) {
        out.push({ ...message, messageKey: key });
      }
    }
  }
  return out;
}

async function loadRoundPushState(roundId: string): Promise<RoundPushSnapshot | null> {
  const gated = await loadGatedPushRound(roundId);
  if (!gated) return null;
  const messages =
    gated.view && gated.follows.length > 0 ? composeRoundMessages(gated.view, gated.follows, "paired") : [];
  return { tournamentId: gated.tournamentId, roundNumber: gated.roundNumber, view: gated.view, messages };
}

/**
 * Whether anybody follows the round's tournament: one primary-key read of the
 * round and at most one follow row (indexed by `tournamentId`). The edit of a
 * tournament nobody follows pays this read and nothing more.
 */
async function roundHasFollows(roundId: string): Promise<boolean> {
  const round = await db.round.findUnique({
    where: { id: roundId },
    select: { tournament: { select: { pushFollows: { take: 1, select: { id: true } } } } },
  });
  return (round?.tournament.pushFollows.length ?? 0) > 0;
}

/**
 * The round's push state before an edit; take it before the write's
 * transaction. Null when push is off for the round, nobody follows its
 * tournament (then the edit reads nothing after its write either) or the read
 * failed (the edit then sends nothing). Never throws.
 */
export async function snapshotRoundPush(roundId: string): Promise<RoundPushSnapshot | null> {
  if (!pushEnabled()) return null;
  try {
    if (!(await roundHasFollows(roundId))) return null;
    return await loadRoundPushState(roundId);
  } catch (err) {
    console.error("[push] snapshot failed for round", roundId, err);
    return null;
  }
}

/** Loads the round after the edit, diffs and sends. Never rejects. */
export async function notifyRoundChanged(
  before: RoundPushSnapshot | null,
  roundId: string,
  deps: SendPushDeps = {},
): Promise<void> {
  if (!before) return;
  try {
    const after = await loadRoundPushState(roundId);
    if (!after) return;
    await sendPrepared(diffRoundPush(before, after), deps);
  } catch (err) {
    console.error("[push] changed notification failed for round", roundId, err);
  }
}

/** Fire-and-forget `notifyRoundChanged`, after the edit committed. */
export function fireRoundChanged(before: RoundPushSnapshot | null, roundId: string): void {
  if (!before) return;
  void notifyRoundChanged(before, roundId);
}

/**
 * The `withdrawn` messages of a deletion, read before it: the round, or for a
 * package deletion (`allRounds`, a whole schedule) its current round only —
 * the lowest-numbered round that is not COMPLETED, the one a follower was told
 * about (a schedule pushes its next round only when the round before it
 * completes, `fireNextRoundPaired`). One message per target. Never throws.
 */
export async function snapshotRoundWithdrawal(target: {
  tournamentId: string;
  roundId: string;
  allRounds: boolean;
}): Promise<PushMessage[]> {
  if (!pushEnabled()) return [];
  try {
    const roundId = target.allRounds
      ? (
          await db.round.findFirst({
            where: { tournamentId: target.tournamentId, status: { not: "COMPLETED" } },
            orderBy: { roundNumber: "asc" },
            select: { id: true },
          })
        )?.id
      : target.roundId;
    return roundId ? await prepareRoundPush(roundId, "withdrawn") : [];
  } catch (err) {
    console.error("[push] withdrawal snapshot failed for round", target.roundId, err);
    return [];
  }
}

/** Sends the `withdrawn` messages after the deletion committed. Fire-and-forget. */
export function fireRoundWithdrawn(messages: readonly PushMessage[]): void {
  if (messages.length === 0) return;
  sendPrepared(messages).catch((err) => {
    console.error("[push] withdrawn notification failed", err);
  });
}

/**
 * A team match moved to another date (team leagues, Phase 3: a date set or
 * cleared, a postponement): its teams' and players' followers get the new
 * date. Fire-and-forget after the commit; never rejects; a tournament nobody
 * follows pays one read.
 */
export async function notifyMatchRescheduled(
  roundId: string,
  match: { homeTeamId: string; awayTeamId: string | null },
  at: Date | null,
  deps: SendPushDeps = {},
): Promise<void> {
  if (!pushEnabled() || match.awayTeamId === null) return;
  try {
    if (!(await roundHasFollows(roundId))) return;
    const gated = await loadGatedPushRound(roundId);
    if (!gated?.view || gated.follows.length === 0) return;
    const messages = composeRescheduledMessages(gated.view, gated.follows, { homeTeamId: match.homeTeamId, awayTeamId: match.awayTeamId }, at);
    await sendPrepared(messages, deps);
  } catch (err) {
    console.error("[push] rescheduled notification failed for round", roundId, err);
  }
}

/** `notifyMatchRescheduled` without waiting. */
export function fireMatchRescheduled(roundId: string, match: { homeTeamId: string; awayTeamId: string | null }, at: Date | null): void {
  void notifyMatchRescheduled(roundId, match, at);
}

/** A match of a round whose effective date changed, with its new date (null: open). */
export interface RescheduledMatch {
  homeTeamId: string;
  awayTeamId: string | null;
  at: Date | null;
}

/**
 * Several matches of one round moved at once (a match day's new date, the
 * season calendar, match dates cleared — review finding 18): one push per
 * device that follows any of them (`composeRoundRescheduledMessages`). After
 * the commit; never throws.
 */
export async function notifyRoundRescheduled(
  roundId: string,
  matches: readonly RescheduledMatch[],
  deps: SendPushDeps = {},
): Promise<void> {
  const real = matches.filter((m): m is RescheduledMatch & { awayTeamId: string } => m.awayTeamId !== null);
  if (!pushEnabled() || real.length === 0) return;
  try {
    if (!(await roundHasFollows(roundId))) return;
    const gated = await loadGatedPushRound(roundId);
    if (!gated?.view || gated.follows.length === 0) return;
    await sendPrepared(composeRoundRescheduledMessages(gated.view, gated.follows, real), deps);
  } catch (err) {
    console.error("[push] rescheduled notification failed for round", roundId, err);
  }
}

/** `notifyRoundRescheduled` without waiting. */
export function fireRoundRescheduled(roundId: string, matches: readonly RescheduledMatch[]): void {
  void notifyRoundRescheduled(roundId, matches);
}

/**
 * A league match's result (team leagues, Phase 5): a captain's entry
 * (`entered`, sent only when the division releases results before approval —
 * the caller decides) or the director's approval (`approved`): the followers
 * of its teams and players get the match score, one message per device.
 * Fire-and-forget after the commit; never rejects.
 */
export async function notifyMatchResult(
  roundId: string,
  match: { homeTeamId: string; awayTeamId: string | null; score: string },
  kind: "entered" | "approved",
  deps: SendPushDeps = {},
): Promise<void> {
  if (!pushEnabled() || match.awayTeamId === null) return;
  try {
    if (!(await roundHasFollows(roundId))) return;
    const gated = await loadGatedPushRound(roundId);
    if (!gated?.view || gated.follows.length === 0) return;
    const messages = composeMatchResultMessages(gated.view, gated.follows, { homeTeamId: match.homeTeamId, awayTeamId: match.awayTeamId, score: match.score }, kind);
    await sendPrepared(messages, deps);
  } catch (err) {
    console.error("[push] match result notification failed for round", roundId, err);
  }
}

/** `notifyMatchResult` without waiting. */
export function fireMatchResult(roundId: string, match: { homeTeamId: string; awayTeamId: string | null; score: string }, kind: "entered" | "approved"): void {
  void notifyMatchResult(roundId, match, kind);
}
