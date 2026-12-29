/**
 * Moved-out rows: one person, two Player rows in one event. The rule, its
 * pure helpers and `isSamePerson` live in `moved-out-rules.ts` (no runtime
 * Prisma import, so client bundles may reach them) and are re-exported here;
 * this module adds `movedOutRowSql`, the same rule as a SQL predicate for raw
 * aggregations.
 */
import { Prisma } from "@/generated/prisma/client";

export {
  type EventPlayerRow,
  isSamePerson,
  findMovedOutRows,
  countWithoutMovedOut,
  MOVED_OUT_PLAYER_SELECT,
  toEventPlayerRow,
} from "@/lib/event/moved-out-rules";

const ALIAS = /^[a-z_][a-z0-9_]*$/;

/**
 * SQL predicate: TRUE when the Player row `player` (its tournament joined as
 * `tournament`) is a moved-out row — the rule of `findMovedOutRows` as SQL.
 * `otherTournamentFilter` (raw SQL over the alias `mo_t`) limits the scope
 * the other row must lie in, e.g. `mo_t."visibility" = 'PUBLISHED'`. Aliases
 * and the filter are code constants, never user input.
 */
export function movedOutRowSql(opts: {
  player: string;
  tournament: string;
  otherTournamentFilter?: string;
}): Prisma.Sql {
  const { player: p, tournament: t, otherTournamentFilter } = opts;
  if (!ALIAS.test(p) || !ALIAS.test(t)) throw new Error(`movedOutRowSql: bad alias ${p} / ${t}`);
  const o = "mo_p";
  const ot = "mo_t";
  const v = (alias: string, col: string) => `NULLIF(btrim(${alias}."${col}"), '')`;
  const both = (col: string) => `${v(p, col)} IS NOT NULL AND ${v(o, col)} IS NOT NULL`;
  const differs = (col: string) => `(${both(col)} AND ${v(p, col)} <> ${v(o, col)})`;
  const equals = (col: string) => `(${both(col)} AND ${v(p, col)} = ${v(o, col)})`;
  const dsb = (alias: string) =>
    `CASE WHEN ${v(alias, "pkz")} IS NOT NULL AND ${alias}."dwzIndex" IS NOT NULL THEN ${v(alias, "pkz")} || '-' || ${alias}."dwzIndex"::text END`;
  const name = (alias: string) => `lower(regexp_replace(btrim(${alias}."name"), '\\s+', ' ', 'g'))`;
  const email = (alias: string) => `lower(${v(alias, "email")})`;
  const time = (alias: string) => `COALESCE(${alias}."withdrawnAt", '-infinity'::timestamp)`;

  const sql = `(
    ${p}."active" = false AND ${t}."eventId" IS NOT NULL AND EXISTS (
      SELECT 1 FROM "Player" ${o}
      JOIN "Tournament" ${ot} ON ${ot}."id" = ${o}."tournamentId"
      WHERE ${ot}."eventId" = ${t}."eventId"
        AND ${o}."tournamentId" <> ${p}."tournamentId"
        AND ${o}."id" <> ${p}."id"
        ${otherTournamentFilter ? `AND (${otherTournamentFilter})` : ""}
        AND (
          ${o}."active" = true
          OR ${time(o)} > ${time(p)}
          OR (${time(o)} = ${time(p)} AND ${o}."id" COLLATE "C" < ${p}."id" COLLATE "C")
        )
        AND NOT ${differs("fideId")}
        AND NOT ${differs("nationalId")}
        AND NOT ${differs("userId")}
        AND NOT (${dsb(p)} IS NOT NULL AND ${dsb(o)} IS NOT NULL AND ${dsb(p)} <> ${dsb(o)})
        AND NOT (${p}."birthDate" IS NOT NULL AND ${o}."birthDate" IS NOT NULL AND ${p}."birthDate" <> ${o}."birthDate")
        AND (
          ${equals("fideId")}
          OR ${equals("nationalId")}
          OR (${dsb(p)} IS NOT NULL AND ${dsb(p)} = ${dsb(o)})
          OR (
            (${equals("userId")} OR (${email(p)} IS NOT NULL AND ${email(p)} = ${email(o)}))
            AND ${name(p)} <> '' AND ${name(p)} = ${name(o)}
          )
        )
    )
  )`;
  return Prisma.raw(sql);
}
