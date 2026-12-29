/**
 * The one seed (`prisma/seed/run.ts`), as the offline server loads it — only
 * through a lazy `import()` in `service.ts`, inside the offline profile.
 *
 * Its own module so the hosted build can leave the seed out: there
 * `next.config.ts` (`src/lib/offline/build.ts`, Turbopack `resolveAlias`)
 * points this specifier at `hosted-build-stub.ts`, so neither the seed nor
 * what only it imports is bundled or traced into a hosted `.next/standalone`.
 * The offline build bundles it like any import.
 */
export { seedDatabase, SEED_TOURNAMENT_COUNT } from "../../../../prisma/seed/run";
