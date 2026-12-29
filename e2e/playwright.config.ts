import { defineConfig } from "@playwright/test";
import { offlineProfileGrepInvert, offlineProfileIgnores } from "./offline-profile";

const DRIVER = process.env.E2E_DRIVER || "api";
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
// The offline binary (tests/binary, `./e2e/run.sh --driver binary`): the specs
// start the binary themselves; no dev server, no database helpers — the
// global setup logs in through the dev server and the teardown TRUNCATEs
// the hosted database, neither of which exists there.
const BINARY = DRIVER === "binary";
// The offline sync between two servers (tests/sync, `./e2e/run.sh --driver
// sync`): e2e/sync/run-sync.sh starts both; no dev server, no global setup.
const SYNC = DRIVER === "sync";
const OWN_SERVERS = BINARY || SYNC;

export default defineConfig({
  ...(OWN_SERVERS ? {} : { globalSetup: "./global-setup.ts", globalTeardown: "./global-teardown.ts" }),
  testDir: "./tests",
  // 90s per test (was 60s). The Board Grid redesign and the role-aware
  // landing chain add a few hundred ms each; under workers=4 cold-compile
  // contention the very first test of a UI run can blow 60s. The
  // global-setup warmCompile() takes care of the auth/login routes but
  // not every product page, so individual specs still need slack on
  // first encounter.
  timeout: 90_000,
  retries: process.env.CI ? 2 : 1,
  workers: OWN_SERVERS ? 1 : process.env.CI ? 2 : 4,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],

  use: {
    baseURL: BASE_URL,
    extraHTTPHeaders: { Accept: "application/json" },
    // The app registers its service worker on every page, under `next dev`
    // too (src/components/pwa/sw-register.tsx), and the worker then fetches
    // every same-origin GET itself. `page.route` does not see requests a
    // service worker makes, so specs that mock or hold requests would stop
    // working. A spec that needs the worker (web push) opts in with
    // `test.use({ serviceWorkers: "allow" })`.
    serviceWorkers: "block",
  },

  projects: [
    {
      name: "api",
      testDir: "./tests",
      testIgnore: ["**/ui/**", "**/push-real/**", "**/binary/**", "**/sync/**", ...offlineProfileIgnores()],
      grepInvert: offlineProfileGrepInvert(),
    },
    {
      name: "ui",
      testDir: "./tests",
      testIgnore: ["**/push-real/**", "**/binary/**", "**/sync/**", ...offlineProfileIgnores()],
      grepInvert: offlineProfileGrepInvert(),
      use: { browserName: "chromium" as const, headless: !process.env.HEADED },
    },
    // Web push with a real push service (opt-in, needs the internet):
    // tests/push-real/real-delivery.spec.ts. E2E_DRIVER=push-firefox |
    // push-chromium; the tournament is driven through the API driver. The
    // spec opens its own persistent browser profile (Chromium subscribes in
    // no other).
    {
      name: "push-firefox",
      testDir: "./tests/push-real",
      use: {
        browserName: "firefox" as const,
        headless: !process.env.HEADED,
        launchOptions: {
          firefoxUserPrefs: {
            // Playwright's Firefox ships with push off and no push server.
            "dom.push.enabled": true,
            "dom.push.connection.enabled": true,
            "dom.push.serverURL": "wss://push.services.mozilla.com/",
            "dom.serviceWorkers.enabled": true,
            // Service workers on http://localhost as on a secure origin.
            "dom.serviceWorkers.testing.enabled": true,
            "dom.webnotifications.enabled": true,
            // 1 = allow: the dialog's permission request is granted.
            "permissions.default.desktop-notification": 1,
          },
        },
      },
    },
    {
      name: "push-chromium",
      testDir: "./tests/push-real",
      use: {
        browserName: "chromium" as const,
        // Always with a window: a headless Chromium gets a subscription the
        // push service answers with 410 (and the headless shell of the ui
        // project has no push service at all). Without a display run it
        // under one: xvfb-run -a ./e2e/run.sh --driver push-chromium
        headless: false,
      },
    },
    // The offline single-file binary (opt-in; docs/plans/offline-single-binary.md,
    // Phase 2): only through ./e2e/run.sh --driver binary [--target …], which
    // builds it, gives it an empty home and cuts the network. One instance,
    // serial specs.
    {
      name: "binary",
      testDir: "./tests/binary",
      fullyParallel: false,
      retries: 0,
    },
    // The offline sync (opt-in; Phase 3b): only through ./e2e/run.sh --driver sync.
    {
      name: "sync",
      testDir: "./tests/sync",
      fullyParallel: false,
      retries: 0,
      use: { browserName: "chromium" as const, headless: !process.env.HEADED },
    },
  ].filter((p) => p.name === DRIVER),

  // e2e/run.sh starts the server itself (a production build by default,
  // `--start-server`; or `--start-dev`; for `--profile offline` always) and
  // sets E2E_SERVER_STARTED: then Playwright starts none; the binary and sync
  // drivers start their own servers. Run directly (`npx playwright test`),
  // Playwright uses a server answering at BASE_URL or starts the dev server —
  // a convenience for one spec at a time, not the gate.
  ...(OWN_SERVERS || process.env.E2E_SERVER_STARTED
    ? {}
    : {
        webServer: {
          command: "npm run dev",
          url: BASE_URL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }),
});
