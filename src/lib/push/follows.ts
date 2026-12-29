/**
 * What one device may follow in one tournament (docs/plans/web-push-notifications.md
 * §2): at most `MAX_PUSH_FOLLOW_TARGETS` targets, each once, every player or
 * team of this tournament. Pure: the route passes the tournament's player and
 * team ids and translates the returned key in the `push` namespace.
 */

/** Most targets one device follows in one tournament (Journey B: a parent, a coach). */
export const MAX_PUSH_FOLLOW_TARGETS = 20;

/** One follow target: a player, a team, or the whole tournament. */
export type PushFollowTarget = { playerId: string } | { teamId: string } | { tournament: true };

/** `push` keys `validatePushFollowTargets` answers (src/i18n/__tests__/lib-message-keys.test.ts). */
export const PUSH_FOLLOW_ERROR_KEYS = [
  "follow.tooMany",
  "follow.duplicate",
  "follow.unknownPlayer",
  "follow.unknownTeam",
] as const;
export type PushFollowErrorKey = (typeof PUSH_FOLLOW_ERROR_KEYS)[number];

export interface PushFollowViolation {
  code: PushFollowErrorKey;
  params: Record<string, string | number>;
}

/** The target's identity for the duplicate check. */
function targetKey(target: PushFollowTarget): string {
  if ("playerId" in target) return `p:${target.playerId}`;
  if ("teamId" in target) return `t:${target.teamId}`;
  return "all";
}

/**
 * The first reason a device's follow set for a tournament is refused (400),
 * or null. An empty set is valid: it unfollows the tournament.
 */
export function validatePushFollowTargets(
  targets: readonly PushFollowTarget[],
  tournament: { playerIds: ReadonlySet<string>; teamIds: ReadonlySet<string> },
): PushFollowViolation | null {
  if (targets.length > MAX_PUSH_FOLLOW_TARGETS) {
    return { code: "follow.tooMany", params: { max: MAX_PUSH_FOLLOW_TARGETS } };
  }
  const seen = new Set<string>();
  for (const target of targets) {
    const key = targetKey(target);
    if (seen.has(key)) return { code: "follow.duplicate", params: {} };
    seen.add(key);
    if ("playerId" in target && !tournament.playerIds.has(target.playerId)) {
      return { code: "follow.unknownPlayer", params: {} };
    }
    if ("teamId" in target && !tournament.teamIds.has(target.teamId)) {
      return { code: "follow.unknownTeam", params: {} };
    }
  }
  return null;
}
