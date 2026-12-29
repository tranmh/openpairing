-- League WTO port, phase 1 (docs/plans/league-wto-port.md; rule reference
-- docs/plans/league-wto-rules.md): the SVW WTO (Fassung 28.06.2025) becomes
-- the default of a league division.
--
-- "Division of a league season" below = a team tournament (SWISS_TEAM,
-- RR_TEAM, KNOCKOUT_TEAM), not a test copy, whose Event is a LEAGUE_SEASON —
-- or, on the offline binary, which carries the season fact
-- ("remoteLeagueSeason" = true).
--
-- What survives: every row of every table. Every column of every tournament
-- that is not a division of a league season keeps its value, except one
-- parameter key on its TEAM_BERLIN tiebreak rows (step 4), which keeps its
-- ranking exactly as it was. Squad entries, lineups, reports, results: untouched.
-- What changes:
--   1. New enum "LeagueReportMode"; "Tournament" gets "leagueReportMode"
--      (NOT NULL DEFAULT 'DIRECT', a constant default: catalog-only),
--      "leagueSquadRules" TEXT and "relegationMax" INTEGER (nullable, no
--      default). Column defaults of the existing columns do NOT change (they
--      are read for non-league team tournaments too, and the form refine
--      refuses non-default values on individual tournaments); a new division
--      gets the WTO through the SVW preset applied when it enters a season.
--   2. Each division's "leagueLineupRules" JSON gets "lockInAppearances" /
--      "guestsPerMatch" from its season's "Event"."squadLockInAppearances" /
--      "squadGuestQuota" (only where those were set; unset = the reader's WTO
--      default 3 / none); "leagueSquadRules" gets "maxTeamsPerPlayer" from
--      "squadMaxRosters" (where set; else the WTO default 2).
--   3. Divisions of a league season are set to the WTO values:
--      leagueForfeitDeduction / leagueDeductionTitle / leagueWithdrawnLast =
--      true, leagueStrikeWithdrawnPercent = 50, leagueReportEntrySide = HOME,
--      leagueReportMode = DIRECT (team leagues are deployed but unused).
--   4. TEAM_BERLIN without a parameter now means the direct encounters
--      (§ 15 (2)); "every match" is the parameter {"allMatches": true}. Rows of
--      tournaments that are NOT divisions of a league season and had the old
--      "every match" meaning (no "directEncounterOnly": true) get
--      "allMatches": true, so their ranking does not change. Divisions keep
--      their rows and take the WTO meaning.
--   5. "Event" drops "squadGuestQuota", "squadLockInAppearances",
--      "squadMaxRosters" (their values were copied in step 2).
-- Locks: CREATE TYPE and ADD COLUMN (nullable / constant default) are
--   catalog-only: ACCESS EXCLUSIVE on "Tournament" for milliseconds. The
--   UPDATEs take row locks on the division rows and on the TEAM_BERLIN
--   tiebreak rows only (a handful in production). DROP COLUMN is catalog-only
--   (ACCESS EXCLUSIVE on "Event", milliseconds; no rewrite).
-- Rollback (forward-fix preferred): re-add the three Event columns
--   (ALTER TABLE "Event" ADD COLUMN "squadGuestQuota" INTEGER, ADD COLUMN
--   "squadLockInAppearances" INTEGER, ADD COLUMN "squadMaxRosters" INTEGER;
--   values from the pre-deploy backup or the divisions' rules), then
--   ALTER TABLE "Tournament" DROP COLUMN "leagueReportMode", DROP COLUMN
--   "leagueSquadRules", DROP COLUMN "relegationMax"; DROP TYPE "LeagueReportMode";
--   UPDATE "TiebreakConfig" SET parameters = parameters - 'allMatches'
--   WHERE "tiebreakType" = 'TEAM_BERLIN'; the division values of step 3 from the
--   backup; then `prisma migrate resolve --rolled-back 20261221000000_league_wto_defaults`.
-- Offline binary: the migration head moves; an older binary updates before it
--   syncs (as with every migration).

-- 1. New enum and columns
CREATE TYPE "LeagueReportMode" AS ENUM ('DIRECT', 'CONFIRM', 'DIRECTOR');

ALTER TABLE "Tournament" ADD COLUMN     "leagueReportMode" "LeagueReportMode" NOT NULL DEFAULT 'DIRECT',
ADD COLUMN     "leagueSquadRules" TEXT,
ADD COLUMN     "relegationMax" INTEGER;

-- 2. The season values move into the division rules
UPDATE "Tournament" t
SET "leagueLineupRules" = (
  CASE
    WHEN t."leagueLineupRules" IS NOT NULL
      AND pg_input_is_valid(t."leagueLineupRules", 'jsonb')
      AND jsonb_typeof(t."leagueLineupRules"::jsonb) = 'object'
    THEN t."leagueLineupRules"::jsonb
    ELSE '{}'::jsonb
  END
  || jsonb_strip_nulls(jsonb_build_object('lockInAppearances', e."squadLockInAppearances", 'guestsPerMatch', e."squadGuestQuota"))
)::text
FROM "Event" e
WHERE e.id = t."eventId"
  AND e.kind = 'LEAGUE_SEASON'
  AND t.type IN ('SWISS_TEAM', 'RR_TEAM', 'KNOCKOUT_TEAM')
  AND t."isTestCopy" = false
  AND (e."squadLockInAppearances" IS NOT NULL OR e."squadGuestQuota" IS NOT NULL);

UPDATE "Tournament" t
SET "leagueSquadRules" = jsonb_build_object('maxTeamsPerPlayer', e."squadMaxRosters")::text
FROM "Event" e
WHERE e.id = t."eventId"
  AND e.kind = 'LEAGUE_SEASON'
  AND t.type IN ('SWISS_TEAM', 'RR_TEAM', 'KNOCKOUT_TEAM')
  AND t."isTestCopy" = false
  AND e."squadMaxRosters" IS NOT NULL;

-- 3. Divisions of a league season: the WTO values
UPDATE "Tournament" t
SET "leagueForfeitDeduction" = true,
    "leagueDeductionTitle" = true,
    "leagueWithdrawnLast" = true,
    "leagueStrikeWithdrawnPercent" = 50,
    "leagueReportEntrySide" = 'HOME',
    "leagueReportMode" = 'DIRECT'
WHERE t.type IN ('SWISS_TEAM', 'RR_TEAM', 'KNOCKOUT_TEAM')
  AND t."isTestCopy" = false
  AND (
    t."remoteLeagueSeason" = true
    OR EXISTS (SELECT 1 FROM "Event" e WHERE e.id = t."eventId" AND e.kind = 'LEAGUE_SEASON')
  );

-- 4. TEAM_BERLIN outside league seasons keeps "every match"
UPDATE "TiebreakConfig" c
SET parameters = (CASE WHEN jsonb_typeof(c.parameters) = 'object' THEN c.parameters ELSE '{}'::jsonb END) || '{"allMatches": true}'::jsonb
WHERE c."tiebreakType" = 'TEAM_BERLIN'
  AND NOT (c.parameters IS NOT NULL AND jsonb_typeof(c.parameters) = 'object' AND c.parameters -> 'directEncounterOnly' = 'true'::jsonb)
  AND NOT EXISTS (
    SELECT 1 FROM "Tournament" t
    WHERE t.id = c."tournamentId"
      AND t.type IN ('SWISS_TEAM', 'RR_TEAM', 'KNOCKOUT_TEAM')
      AND t."isTestCopy" = false
      AND (
        t."remoteLeagueSeason" = true
        OR EXISTS (SELECT 1 FROM "Event" e WHERE e.id = t."eventId" AND e.kind = 'LEAGUE_SEASON')
      )
  );

-- 5. The superseded season columns
ALTER TABLE "Event" DROP COLUMN "squadGuestQuota",
DROP COLUMN "squadLockInAppearances",
DROP COLUMN "squadMaxRosters";
