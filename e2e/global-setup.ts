import { execSync } from "child_process";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

/**
 * Hit each route Playwright will need on a cold dev server so Turbopack
 * compiles it once, here, instead of N times concurrently during the
 * first parallel batch of tests.
 *
 * Without this, the FIRST test of a UI run picks up the cold-compile cost
 * for /api/auth/csrf + /api/auth/providers + /api/auth/callback/credentials
 * + /api/auth/session + /login + /tournaments + /me + /admin and burns its
 * 60s timeout budget on Turbopack instead of actually testing anything.
 */
async function warmCompile(): Promise<void> {
  // Only warm up if the server is reachable. CI runs migrate first, dev
  // assumes the server is already up via webServer.url.
  const routes: Array<{ path: string; method?: string }> = [
    { path: "/api/auth/csrf" },
    { path: "/api/auth/providers" },
    { path: "/api/auth/session" },
    { path: "/login" },
    { path: "/tournaments" },
    { path: "/me" },
    { path: "/admin" },
    { path: "/register" },
    // Broadcast routes (Part A + B): deeply-nested dynamic API segments that
    // otherwise cold-compile concurrently across the parallel broadcast specs
    // and race to a transient 404. A dummy id compiles the module (it returns
    // 401/404, which is fine — the point is forcing Turbopack to build it).
    { path: "/api/tournaments/warmup/broadcast/sources" },
    { path: "/api/tournaments/warmup/broadcast/sources/x", method: "PATCH" },
    { path: "/api/tournaments/warmup/broadcast/games" },
    { path: "/api/tournaments/warmup/broadcast/games/x/match", method: "POST" },
    { path: "/api/tournaments/warmup/broadcast/upload", method: "POST" },
    { path: "/api/tournaments/warmup/broadcast/ingest", method: "POST" },
    { path: "/api/tournaments/warmup/broadcast/test-connection", method: "POST" },
    { path: "/api/public/tournaments/warmup/broadcast/snapshot" },
    { path: "/api/public/tournaments/warmup/games.pgn" },
    { path: "/api/public/tournaments/warmup/snapshot/games" },
    { path: "/public/tournaments/warmup/games" },
    { path: "/public/kiosk/warmup" },
    { path: "/tournaments/warmup/broadcast" },
  ];
  // Hit them in series — concurrency would defeat the purpose, since the
  // bottleneck is Turbopack compiling one route at a time anyway.
  for (const route of routes) {
    try {
      const res = await fetch(`${BASE_URL}${route.path}`, {
        method: route.method ?? "GET",
        redirect: "manual",
        ...(route.method && route.method !== "GET"
          ? { headers: { "Content-Type": "application/json" }, body: "{}" }
          : {}),
      });
      // Consume body so the connection releases promptly.
      await res.text().catch(() => "");
    } catch {
      // Don't fail the suite if a single route doesn't warm — the test
      // that hits it will eat the cold-compile cost, and the surrounding
      // test timeout (60s) is generous enough that it's still a test
      // failure rather than a setup crash.
    }
  }
}

/**
 * Generate e2e/fixtures/slug-id-map.json from the current DB.
 *
 * The screenshot-tour spec (ui driver) resolves tournament-by-slug targets
 * through this map. It's a generated artifact (gitignored) — without it the
 * spec used to throw at collection time and abort the whole ui run. Running
 * the generator here guarantees the file exists for every ui run; if the DB
 * has no seeded tournaments the map is just empty and slug targets get
 * skipped (run `npm run seed` first to populate it). Never fatal: a failure
 * here leaves the spec to fall back to an empty map on its own.
 */
function generateSlugIdMap(): void {
  try {
    execSync("npx tsx scripts/inspect-seed.ts", { stdio: "inherit" });
  } catch {
    console.warn(
      "[global-setup] slug-id-map generation failed — screenshot-tour will " +
        "skip tournament-by-slug targets.",
    );
  }
}

export default async function globalSetup() {
  if (process.env.CI) {
    execSync("npx prisma migrate deploy", { stdio: "inherit" });
  }
  if ((process.env.E2E_DRIVER || "api") === "ui") {
    generateSlugIdMap();
  }
  await warmCompile();
}
