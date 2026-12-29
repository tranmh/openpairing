import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    globals: true,
    setupFiles: ["./src/test/setup-intl.ts"],
    env: {
      // Route 5xx responses go through errorResponse() → notifyAdmin()
      // (src/lib/api/route.ts). Keep the real alert path (DB dedup, SMTP)
      // out of unit tests that drive a route into a 500 with partial DB
      // mocks. Tests of notifyAdmin itself delete this in beforeEach.
      ADMIN_NOTIFICATION_ENABLED: "false",
      // Test seam of src/lib/app-settings.ts: the runtime settings are not
      // read from the database, so a reachable database with a stored
      // "notify.adminEnabled" = "true" cannot switch alerting back on under
      // the line above. Tests of the settings opt in with
      // vi.stubEnv("APP_SETTINGS_DATABASE_READS", "on").
      APP_SETTINGS_DATABASE_READS: "off",
      // The offline app's daily hello (src/lib/offline/hello.ts, Phase 3c):
      // never in a test run. A test of the hello switches it on with a
      // loopback OPENPAIRING_SERVER_URL; the hello itself also refuses any
      // non-loopback server under Vitest (guard test: hello-guard.test.ts).
      OPENPAIRING_HELLO: "off",
    },
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      // Agent worktrees from parallel-agent runs hold stale copies of every
      // test file; don't double-run them.
      ".claude/worktrees/**",
      // Playwright e2e specs have their own runner.
      "e2e/**",
      // Integration suite: tests that spawn external binaries (bbpPairings,
      // pg_dump), parse real Office/PDF/RTF fixtures, hit a real Postgres
      // instance, or are otherwise heavy. Default `npm test` skips them so
      // the suite stays fast for deploy.sh's preflight; run with
      // `npm run test:integration`.
      ...(process.env.RUN_INTEGRATION ? [] : ["**/*.integration.test.ts"]),
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
