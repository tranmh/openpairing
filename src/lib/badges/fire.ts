/**
 * Fire-and-forget badge sync of one profile, after a claim has committed
 * (docs/plans/player-journey-bundle.md, D2): the badges the person earned
 * before claiming appear at once. Errors are logged, never thrown — the
 * claim must not fail because of a badge.
 */
export function fireBadgeSyncForProfile(profileId: string, profileKey: string): void {
  import("./award")
    .then(({ syncBadgesForProfile }) => syncBadgesForProfile(profileId, profileKey))
    .catch((err) => {
      console.error("[badges] sync failed for profile", profileId, err);
    });
}
