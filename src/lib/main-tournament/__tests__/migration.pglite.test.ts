/**
 * The migration 20270201120000_stages_in_one_tournament on a database of the
 * version before: stages stored as tournaments of their own become stages of
 * one tournament, nothing else changes
 * (docs/plans/one-tournament-stages-weights-profile.md, 1.1).
 */
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { applyMigrations, readMigrationsDir } from "@/lib/offline/migrate";
import { pgliteMigrationExecutor } from "@/lib/offline/pglite";

const NAME = "20270201120000_stages_in_one_tournament";

it("joins a tree of stages under its main tournament and keeps the old addresses", async () => {
  const pg = await PGlite.create({ extensions: { pg_trgm } });
  const db = pgliteMigrationExecutor(pg);
  const all = await readMigrationsDir(path.join(process.cwd(), "prisma/migrations"));
  await applyMigrations(db, all.filter((m) => m.name < NAME));
  await pg.exec(`INSERT INTO "User" ("id","email","name","passwordHash","updatedAt") VALUES ('u','u@example.org','U','x',now())`);
  const tournament = (id: string, slug: string) =>
    pg.query(`INSERT INTO "Tournament" ("id","name","type","rounds","createdById","publicSlug","updatedAt") VALUES ($1,$2,'SWISS',3,'u',$3,'2026-01-01')`, [id, id, slug]);
  for (const [id, slug] of [["open", "sommeropen"], ["a", "open-a"], ["b", "open-b"], ["last", "open-last"], ["alone", "alone"], ["cup", "cup"], ["n2", "n2"]] as const) await tournament(id, slug);
  const link = (id: string, from: string, to: string, position: number) => pg.query(`INSERT INTO "TournamentFollowUp" ("id","sourceId","targetId","position") VALUES ($1,$2,$3,$4)`, [id, from, to, position]);
  await link("l1", "open", "b", 2);
  await link("l2", "open", "a", 1);
  await link("l3", "a", "last", 1);
  await link("l4", "cup", "n2", 1);
  await pg.exec(`INSERT INTO "Player" ("id","name","tournamentId","startingRank","updatedAt") VALUES ('p','P','a',1,now())`);

  expect((await applyMigrations(db, all.filter((m) => m.name <= NAME))).applied).toEqual([NAME]);

  const links = (await pg.query(`SELECT "targetId","mainId","number","formerSlug" FROM "TournamentFollowUp" ORDER BY "mainId" DESC,"number"`)).rows;
  expect(links).toEqual([
    { targetId: "a", mainId: "open", number: 2, formerSlug: "open-a" },
    { targetId: "b", mainId: "open", number: 3, formerSlug: "open-b" },
    { targetId: "last", mainId: "open", number: 4, formerSlug: "open-last" },
    { targetId: "n2", mainId: "cup", number: 2, formerSlug: "n2" },
  ]);
  const slugs = Object.fromEntries((await pg.query<{ id: string; publicSlug: string }>(`SELECT "id","publicSlug" FROM "Tournament"`)).rows.map((r) => [r.id, r.publicSlug]));
  expect(slugs).toEqual({ open: "sommeropen", a: "sommeropen~2", b: "sommeropen~3", last: "sommeropen~4", alone: "alone", cup: "cup", n2: "cup~2" });
  expect((await pg.query(`SELECT "tournamentId" FROM "Player"`)).rows).toEqual([{ tournamentId: "a" }]);
  await pg.close();
}, 120_000);
