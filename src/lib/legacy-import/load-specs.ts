import { NEW_ID_SQL, type CopySpec } from "./copy-insert";
import type { MappedEvaluation } from "./map-evaluation";
import type { MappedGame } from "./map-game";
import type { MappedMembership } from "./map-membership";
import type { MappedPerson } from "./map-person";
import type { MappedTournament } from "./map-tournament";
import type { FlatSnapshot } from "./flatten-history";

/**
 * COPY specs for every table the Portal64 import writes.
 *
 * Two invariants make the whole ETL idempotent and resumable:
 *
 *  1. every INSERT ends in `ON CONFLICT … DO NOTHING` on the table's legacy
 *     identity (`legacyId`, `pkz`, or the snapshot's natural key), so a re-run
 *     is a no-op for everything already loaded;
 *  2. every SELECT is `DISTINCT ON` that same key, so duplicates *inside* one
 *     batch collapse before they reach the index.
 *
 * Child rows reference their tournament by legacy id and resolve the cuid FK
 * with a server-side join — no round-tripping ids back into Node.
 */

/** MappedTournament minus the derived `observedAt` (lives on the evaluations). */
export type TournamentLoadRow = Omit<MappedTournament, "observedAt">;

export const personSpec: CopySpec<MappedPerson> = {
  tempTable: "_tmp_legacy_person",
  columns: [
    { name: "pkz", type: "text NOT NULL" },
    { name: "name", type: "text NOT NULL" },
    { name: "vorname", type: "text" },
    { name: "birthYear", type: "integer" },
    { name: "sex", type: "text" },
    { name: "title", type: "text" },
    { name: "nation", type: "text" },
    { name: "fideId", type: "text" },
  ],
  insertSelect: (tmp, cols) => `
    INSERT INTO "LegacyPerson" ("id", ${cols})
    SELECT DISTINCT ON (t."pkz") ${NEW_ID_SQL}, ${cols}
      FROM ${tmp} t
      ORDER BY t."pkz"
    ON CONFLICT ("pkz") DO NOTHING`,
};

export const tournamentSpec: CopySpec<TournamentLoadRow> = {
  tempTable: "_tmp_legacy_tournament",
  columns: [
    { name: "legacyId", type: "integer NOT NULL" },
    { name: "tcode", type: "text" },
    { name: "name", type: "text NOT NULL" },
    { name: "organisationVkz", type: "text" },
    { name: "rounds", type: "integer" },
    { name: "finishedOn", type: "timestamp(3)" },
    { name: "computedOn", type: "timestamp(3)" },
  ],
  insertSelect: (tmp, cols) => `
    INSERT INTO "LegacyDwzTournament" ("id", ${cols})
    SELECT DISTINCT ON (t."legacyId") ${NEW_ID_SQL}, ${cols}
      FROM ${tmp} t
      ORDER BY t."legacyId"
    ON CONFLICT ("legacyId") DO NOTHING`,
};

export const evaluationSpec: CopySpec<MappedEvaluation> = {
  tempTable: "_tmp_legacy_evaluation",
  columns: [
    { name: "legacyId", type: "integer NOT NULL" },
    { name: "pkz", type: "text NOT NULL" },
    { name: "tournamentLegacyId", type: "integer NOT NULL" },
    { name: "dwzOld", type: "integer NOT NULL" },
    { name: "dwzOldIndex", type: "integer NOT NULL" },
    { name: "dwzNew", type: "integer NOT NULL" },
    { name: "dwzNewIndex", type: "integer NOT NULL" },
    { name: "games", type: "integer NOT NULL" },
    { name: "unratedGames", type: "integer" },
    { name: "points", type: "double precision NOT NULL" },
    { name: "we", type: "double precision" },
    { name: "eCoefficient", type: "integer" },
    { name: "achievement", type: "double precision" },
    { name: "level", type: "integer" },
    { name: "observedAt", type: "timestamp(3)" },
  ],
  insertSelect: (tmp) => `
    INSERT INTO "LegacyDwzEvaluation" (
      "id", "legacyId", "pkz", "tournamentId", "dwzOld", "dwzOldIndex",
      "dwzNew", "dwzNewIndex", "games", "unratedGames", "points", "we",
      "eCoefficient", "achievement", "level", "observedAt")
    SELECT DISTINCT ON (t."legacyId")
      ${NEW_ID_SQL}, t."legacyId", t."pkz", lt."id", t."dwzOld", t."dwzOldIndex",
      t."dwzNew", t."dwzNewIndex", t."games", t."unratedGames", t."points", t."we",
      t."eCoefficient", t."achievement", t."level", t."observedAt"
      FROM ${tmp} t
      JOIN "LegacyDwzTournament" lt ON lt."legacyId" = t."tournamentLegacyId"
      ORDER BY t."legacyId"
    ON CONFLICT ("legacyId") DO NOTHING`,
};

export const gameSpec: CopySpec<MappedGame> = {
  tempTable: "_tmp_legacy_game",
  columns: [
    { name: "legacyId", type: "integer NOT NULL" },
    { name: "tournamentLegacyId", type: "integer NOT NULL" },
    { name: "round", type: "integer" },
    { name: "board", type: "integer" },
    { name: "whitePkz", type: "text" },
    { name: "blackPkz", type: "text" },
    { name: "result", type: "text NOT NULL" },
    { name: "pointsWhite", type: "double precision" },
    { name: "pointsBlack", type: "double precision" },
    { name: "playedOn", type: "timestamp(3)" },
  ],
  insertSelect: (tmp) => `
    INSERT INTO "LegacyDwzGame" (
      "id", "legacyId", "tournamentId", "round", "board", "whitePkz",
      "blackPkz", "result", "pointsWhite", "pointsBlack", "playedOn")
    SELECT DISTINCT ON (t."legacyId")
      ${NEW_ID_SQL}, t."legacyId", lt."id", t."round", t."board", t."whitePkz",
      t."blackPkz", t."result", t."pointsWhite", t."pointsBlack", t."playedOn"
      FROM ${tmp} t
      JOIN "LegacyDwzTournament" lt ON lt."legacyId" = t."tournamentLegacyId"
      ORDER BY t."legacyId"
    ON CONFLICT ("legacyId") DO NOTHING`,
};

export const membershipSpec: CopySpec<MappedMembership> = {
  tempTable: "_tmp_legacy_membership",
  columns: [
    { name: "legacyId", type: "integer NOT NULL" },
    { name: "pkz", type: "text NOT NULL" },
    { name: "clubVkz", type: "text NOT NULL" },
    { name: "spielernummer", type: "text" },
    { name: "von", type: "timestamp(3)" },
    { name: "bis", type: "timestamp(3)" },
  ],
  insertSelect: (tmp, cols) => `
    INSERT INTO "LegacyMembership" ("id", ${cols})
    SELECT DISTINCT ON (t."legacyId") ${NEW_ID_SQL}, ${cols}
      FROM ${tmp} t
      ORDER BY t."legacyId"
    ON CONFLICT ("legacyId") DO NOTHING`,
};

/** WP2: the flattened rating history. `type` is constant DWZ. */
export type SnapshotLoadRow = Omit<FlatSnapshot, "type">;

export const snapshotSpec: CopySpec<SnapshotLoadRow> = {
  tempTable: "_tmp_legacy_snapshot",
  columns: [
    { name: "subjectKey", type: "text NOT NULL" },
    { name: "rating", type: "integer NOT NULL" },
    { name: "dwzIndex", type: "integer" },
    { name: "validityPeriod", type: "text" },
    { name: "observedAt", type: "timestamp(3) NOT NULL" },
  ],
  insertSelect: (tmp) => `
    INSERT INTO "RatingHistorySnapshot" (
      "id", "type", "subjectKey", "rating", "dwzIndex", "validityPeriod", "observedAt")
    SELECT DISTINCT ON (t."subjectKey", t."observedAt")
      ${NEW_ID_SQL}, 'DWZ'::"RatingListType", t."subjectKey", t."rating",
      t."dwzIndex", t."validityPeriod", t."observedAt"
      FROM ${tmp} t
      ORDER BY t."subjectKey", t."observedAt", t."dwzIndex" DESC NULLS LAST, t."rating" DESC
    ON CONFLICT ("type", "subjectKey", "observedAt") DO NOTHING`,
};
