import { withSerwist } from "@serwist/turbopack";
import createNextIntlPlugin from "next-intl/plugin";

import { buildDistDir } from "./src/lib/build-dist-dir";
import { securityHeaders } from "./src/lib/security-headers";
import { walkInHeaders, walkInRedirects } from "./src/lib/access-slips/walk-in-routes";
import { offlineBuildConfig } from "./src/lib/offline/build";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default withNextIntl(
  withSerwist({
    output: "standalone",
    // `.next`; `.next-offline` for the offline build; or NEXT_DIST_DIR:
    // e2e/run.sh builds the production server of a test run into `.next-e2e`
    // (`.next-e2e-offline` for `--profile offline`), beside a developer's
    // `.next` / `.next/dev`. One definition, also read by the service
    // worker's precache list (src/lib/sw/precache.ts).
    distDir: buildDistDir(),
    // The offline profile's PGlite: never bundled, in the standalone output
    // only for the offline build (docs/plans/offline-single-binary.md, finding 5).
    ...offlineBuildConfig(),
    // Type-checking is NOT run during `next build`. The `tsc` type-check phase
    // is the memory peak of a Next build and OOM-thrashed the small prod VPS
    // (build hung at "Running TypeScript ..."). It runs earlier as a hard gate
    // in scripts/deploy.sh preflight (`npm run typecheck`) on the dev box, so
    // the prod Docker build only compiles.
    // (ESLint needs no equivalent flag — Next 16 removed the build-time ESLint
    // integration entirely; lint runs separately via `npm run lint` in preflight.)
    typescript: { ignoreBuildErrors: true },
    headers: async () => [
      {
        source: "/:path*",
        headers: [...securityHeaders],
      },
      // After the baseline: the last matching rule wins (finding 85).
      ...walkInHeaders,
    ],
    // The walk-in link's token to its exchange route before rendering (finding 85).
    redirects: async () => walkInRedirects,
  })
);
