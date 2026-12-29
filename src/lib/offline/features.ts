/**
 * What the offline profile switches off (docs/plans/offline-single-binary.md,
 * Phase 1 "Off in profile"), each at one existing choke point:
 *
 * | feature           | choke point (one call)                                       |
 * |-------------------|--------------------------------------------------------------|
 * | mail              | `sendEmail()` in src/lib/email.ts: not sent, `ok: false`,     |
 * |                   | nothing logged (`mail.ts`); the routes that only mail: the    |
 * |                   | explained refusal (`unavailable-routes.ts`)                   |
 * | webPush           | `getPushConfig()` in src/lib/push/config.ts: push "not        |
 * |                   | configured" — no button, nothing sent, the routes' existing   |
 * |                   | refusal                                                       |
 * | trafficAnalytics  | the Umami script tag in src/app/layout.tsx                    |
 * | objectStorage     | `createStorageProvider()` in src/lib/storage/index.ts: never  |
 * |                   | S3, the filesystem mode in `<data dir>/images`                |
 * | the HTTP features | `OFFLINE_UNAVAILABLE_ROUTES` (`unavailable-routes.ts`), one   |
 * |                   | check in src/proxy.ts: the request is answered by the         |
 * |                   | explained refusal of `/api/offline/unavailable`               |
 *
 * The HTTP features: the `pg_dump` job, DWZ / FIDE sync from the federations,
 * import from a URL (and the ingest feeds, which fetch URLs), the ranking /
 * percentile / milestone rebuilds, the postponement requests of a team
 * league (docs/plans/team-leagues.md, Phase 3: the request / consent /
 * decision run online, between the clubs and the league; offline the arbiter
 * sets a match's new date directly), the squad lists of a league season
 * (Phase 4: administered online; the binary validates lineups against each
 * team's read-only snapshot), the captain and club accounts (Phase 5: team
 * officials, club admins, their invitations and the captains' result
 * workflow run online; offline the arbiter enters lineups and results, which
 * arrive online as APPROVED by the director who pushes), the season-wide
 * public league pages (Phase 6: the Ligenplan, the season and club statistics
 * and a club's page read every division of a season and the club directory,
 * which the binary does not carry; a division's own public pages render from
 * the carried division). Their crons and start-up catch-ups are not
 * started in the profile (`startup.ts` replaces the hosted instrumentation).
 * The legacy Portal64 import has no surface in the server
 * (`scripts/import-portal64-dump.ts` only), so nothing is switched.
 *
 * Dependency-free (only `profile.ts`): the mail and push modules import it.
 */
import { isOfflineProfile, type ProfileEnv } from "./profile";

export const OFFLINE_OFF_FEATURES = [
  "mail",
  "webPush",
  "trafficAnalytics",
  "objectStorage",
  "dbBackupJob",
  "federationSync",
  "urlImport",
  "rankingRebuilds",
  "postponementRequests",
  "squadLists",
  "captainAccounts",
  "leagueSeasonPages",
] as const;

export type OfflineOffFeature = (typeof OFFLINE_OFF_FEATURES)[number];

/** True when `feature` is switched off: in the offline profile, every listed feature is. */
export function isOffInOfflineProfile(feature: OfflineOffFeature, env: ProfileEnv = process.env): boolean {
  return OFFLINE_OFF_FEATURES.includes(feature) && isOfflineProfile(env);
}
