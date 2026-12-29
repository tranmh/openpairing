/**
 * The e2e run against a server in the offline profile
 * (`./e2e/run.sh --profile offline`, docs/plans/offline-single-binary.md,
 * Phase 1 "Verification"): the same specs as the hosted run, except the ones
 * listed here — each with its tag and its reason. Read by playwright.config.ts
 * only when E2E_PROFILE=offline; the default run is untouched.
 *
 * Tags:
 * - `off-in-offline-profile`: the spec drives a feature the profile switches
 *   off (src/lib/offline/features.ts); the server answers its explained 409
 *   OFFLINE_UNAVAILABLE, which src/lib/offline/__tests__ pins.
 * - `needs-concurrent-sessions`: the spec's subject is the lock order between
 *   concurrent database sessions, which does not exist on PGlite (one session,
 *   transactions run one after another). The plan's four tests of this kind
 *   are vitest integration tests (`*-race.integration.test.ts`), not e2e
 *   specs, so no e2e spec carries it today; the tag is here for the first one
 *   that does.
 *
 * - `mail-off-in-offline-profile`: the spec expects a mail-sending route to
 *   answer as it does with mail (200 / 400); offline it answers the explained
 *   409 OFFLINE_UNAVAILABLE, feature `mail` (finding 11, pinned by
 *   src/lib/offline/__tests__/unavailable-routes.test.ts and
 *   offline-mail-routes.test.ts). Where only some tests of a spec send mail,
 *   the entry names them (`titles`) and the rest of the spec still runs.
 *
 * Push specs need no entry: without VAPID keys (always so in the profile)
 * they skip themselves, as on a hosted dev server without keys.
 */

export const OFFLINE_PROFILE_VAR = "E2E_PROFILE";

export type OfflineSkipTag = "off-in-offline-profile" | "mail-off-in-offline-profile" | "needs-concurrent-sessions";

export interface OfflineSkip {
  /** Glob relative to e2e/tests, as Playwright's `testIgnore` takes it. */
  spec: string;
  /** Only these tests of the spec (exact titles); absent = the whole spec. */
  titles?: readonly string[];
  tag: OfflineSkipTag;
  reason: string;
}

export const OFFLINE_PROFILE_SKIPS: readonly OfflineSkip[] = [
  // Team leagues (docs/plans/team-leagues.md, "Offline binary"): season and club administration,
  // captain accounts, postponement requests and the season-wide public pages are online only. A
  // division's own pages offline are covered by the sync driver (e2e/tests/sync/sync.spec.ts, 5b).
  {
    spec: "**/api/team-leagues/captain-flow.spec.ts",
    tag: "off-in-offline-profile",
    reason: "season squad lists (POST /api/league/seasons/[id]/squads) and captain accounts are off in the profile",
  },
  {
    spec: "**/api/team-leagues/end-to-end.spec.ts",
    tag: "off-in-offline-profile",
    reason: "season squad lists, captain accounts, postponement requests and the rollover are off in the profile",
  },
  {
    spec: "**/api/team-leagues/squad-lineup-flow.spec.ts",
    tag: "off-in-offline-profile",
    reason: "season squad lists (POST /api/league/seasons/[id]/squads) are off in the profile",
  },
  {
    spec: "**/api/team-leagues/match-facts-flow.spec.ts",
    tag: "off-in-offline-profile",
    reason: "postponement requests (feature postponementRequests) are off in the profile",
  },
  {
    spec: "**/api/team-leagues/public-pages.spec.ts",
    tag: "off-in-offline-profile",
    reason: "the season-wide pages and JSON (league.json, season statistics, club page; feature leagueSeasonPages) are off in the profile",
  },
  {
    spec: "**/api/rankings/rankings.spec.ts",
    tag: "off-in-offline-profile",
    reason: "POST /api/admin/rankings/refresh (ranking rebuild) is off in the profile",
  },
  {
    spec: "**/api/talents/talents.spec.ts",
    tag: "off-in-offline-profile",
    reason: "POST /api/admin/rankings/refresh (ranking rebuild) is off in the profile",
  },
  {
    spec: "**/api/talent-index/talent-index.spec.ts",
    tag: "off-in-offline-profile",
    reason: "POST /api/admin/rankings/refresh (ranking rebuild) is off in the profile",
  },
  {
    spec: "**/api/roles/password-reset.spec.ts",
    tag: "mail-off-in-offline-profile",
    reason: "POST /api/auth/forgot-password only sends a mail: refused in the profile",
  },
  {
    spec: "**/api/tournament-completed-mail.spec.ts",
    tag: "mail-off-in-offline-profile",
    reason: "POST /api/tournaments/[id]/notify-completed only sends mails: refused in the profile",
  },
  {
    spec: "**/self-service/passwordless-auth.spec.ts",
    tag: "mail-off-in-offline-profile",
    reason: "POST /api/auth/email-link/request and /api/auth/forgot-password only send mails: refused in the profile",
  },
  {
    spec: "**/api/route-contract/malformed-json.spec.ts",
    titles: ["auth routes answer 400"],
    tag: "mail-off-in-offline-profile",
    reason: "POST /api/auth/forgot-password is refused (409) before its body is read",
  },
  {
    spec: "**/player-journey/api/claim-profile.spec.ts",
    titles: ["unknown profileKey still returns a deterministic response"],
    tag: "mail-off-in-offline-profile",
    reason: "the e-mail mode of POST /api/public/profile/claim sends a mail: refused in the profile (the code mode runs)",
  },
];

export function isOfflineE2eProfile(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env[OFFLINE_PROFILE_VAR] === "offline";
}

/** The `testIgnore` globs of the offline run (whole specs); none in the default run. */
export function offlineProfileIgnores(env: Readonly<Record<string, string | undefined>> = process.env): string[] {
  return isOfflineE2eProfile(env) ? OFFLINE_PROFILE_SKIPS.filter((s) => !s.titles).map((s) => s.spec) : [];
}

/**
 * The `grepInvert` of the offline run (single tests, `titles`); undefined in
 * the default run and when no entry names tests.
 */
export function offlineProfileGrepInvert(env: Readonly<Record<string, string | undefined>> = process.env): RegExp | undefined {
  if (!isOfflineE2eProfile(env)) return undefined;
  const titles = OFFLINE_PROFILE_SKIPS.flatMap((s) => s.titles ?? []);
  if (titles.length === 0) return undefined;
  const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:${titles.map(escape).join("|")})$`);
}
