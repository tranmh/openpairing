import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { readFileSync } from "node:fs";
import { GLOBAL_FETCH_OBJECTS, isInjectedFetchSeam } from "./src/lib/client/raw-fetch-seam.mjs";
import { slotEntrantPlugin } from "./src/lib/stages/slot-entrant-lint.mjs";
import { tournamentStatusPlugin } from "./src/lib/tournament-status-lint.mjs";
import { offlineSeamsPlugin } from "./src/lib/offline/seams-lint.mjs";

// ─── Tournament type classification guard ──────────────────────────────────
// docs/plans/maintainability-refactoring.md, Issue 1: classify TournamentType /
// StagePairingSystem values only through @/lib/tournament-types (predicates or
// isSystem()). `case` labels stay legal, so a `switch` can still narrow a union.
// A justified exception takes an eslint-disable-next-line with a reason.
const TYPE_LITERALS =
  "SWISS|ROUND_ROBIN|WAM|KNOCKOUT|SWISS_TEAM|RR_TEAM|KNOCKOUT_TEAM|PLACEMENT_BRACKET";

const typeClassificationSelectors = [
  {
    selector: `BinaryExpression[operator=/^[!=]==?$/] > Literal[value=/^(${TYPE_LITERALS})$/]`,
    message:
      "Compare tournament types / pairing systems with the predicates or isSystem() from @/lib/tournament-types.",
  },
  {
    selector:
      "NewExpression[callee.name='Set'] > ArrayExpression > Literal[value=/^(SWISS_TEAM|RR_TEAM|KNOCKOUT_TEAM)$/]",
    message: "Import the set (or a predicate) from @/lib/tournament-types instead of redeclaring it.",
  },
  {
    selector:
      "CallExpression[callee.property.name=/^(endsWith|startsWith)$/] > Literal[value=/^(_TEAM|KNOCKOUT)$/]",
    message:
      "Use isTeamSystem() / entrantKind() / isKnockoutSystem() from @/lib/tournament-types instead of string matching.",
  },
];

const typeClassificationGuard = {
  files: ["src/**/*.{ts,tsx}"],
  ignores: [
    "src/lib/tournament-types.ts",
    "src/generated/**",
    "**/__tests__/**",
    "**/*.test.*",
  ],
  rules: {
    "no-restricted-syntax": ["error", ...typeClassificationSelectors],
  },
};

// ─── API route helper guard ────────────────────────────────────────────────
// docs/plans/maintainability-refactoring.md, Issue 2: route handlers use the
// helpers in src/lib/api/route.ts (conventions: src/app/api/CLAUDE.md). The
// exempt list (with reasons) lives in one JSON file shared with
// src/app/api/__tests__/contract-sweep.test.ts, so the two cannot drift.
// Flat config replaces a rule's options for files matched by a later block,
// so this block repeats the tournament-type selectors for route files.
const routeHelperExempt = JSON.parse(
  readFileSync(new URL("./src/app/api/__tests__/route-helper-exempt.json", import.meta.url), "utf8"),
);
// Route paths contain [segments]; escape glob metacharacters so they match literally.
const literalGlob = (p) => p.replace(/[[\]()*?{}!+@]/g, "\\$&");
const ROUTE_HELPER_EXEMPT = Object.keys(routeHelperExempt.exempt).map(literalGlob);

// Also the handler modules a route keeps beside it in a private `_actions`
// folder (docs/plans/entropy-refactoring-round-2.md, Issue 3): route-level code
// under the same bans. They export plain functions, never a GET/PUT/…
// declaration, so the export selector does not fire there.
const apiRouteHelperGuard = {
  files: ["src/app/api/**/route.ts", "src/app/api/**/_actions/**/*.ts"],
  ignores: ROUTE_HELPER_EXEMPT,
  rules: {
    "no-restricted-syntax": [
      "error",
      ...typeClassificationSelectors,
      {
        selector: "Property[key.name='status'][value.value=500]",
        message:
          "Let route() map unexpected errors to the alerting 500, or call errorResponse(500, …) from @/lib/api-error.",
      },
      {
        selector: "BinaryExpression[operator='in'][left.value='error']",
        message: "Unwrap guard results with authed(await requireX(…)) from @/lib/api/route.",
      },
      {
        selector: "MemberExpression[property.name='flatten']",
        message: "Use validate() / parseBody() from @/lib/api/route: details must be the Zod issues array.",
      },
      {
        selector: "ExportNamedDeclaration > FunctionDeclaration[id.name=/^(GET|POST|PUT|PATCH|DELETE)$/]",
        message: 'Export handlers as `export const GET = route("GET /api/…", { ns }, async (request, params) => …)`.',
      },
      {
        selector: "Literal[value='P2002']",
        message: "Use isUniqueViolation(err) from @/lib/db-errors (re-exported by @/lib/api/route).",
      },
      {
        selector: "Literal[value='P2025']",
        message: "Use isRecordNotFound(err) from @/lib/db-errors (re-exported by @/lib/api/route).",
      },
    ],
  },
};

// ─── API route size guard ──────────────────────────────────────────────────
// docs/plans/entropy-refactoring-round-2.md, Issue 3: a route module (route.ts
// or a handler module in its `_actions/` folder) stays below 350 code lines
// (blank lines and comments not counted); rules and `tx` writers belong in
// src/lib (src/app/api/CLAUDE.md, "Route size"). A file over the limit is
// listed with its reason in route-size-exempt.json, which
// src/app/api/__tests__/route-size-guard.test.ts also reads (it refuses a
// stale entry). Its own rule, so no other block's options are replaced.
const ROUTE_MAX_LINES = 350;
const routeSizeExempt = JSON.parse(
  readFileSync(new URL("./src/app/api/__tests__/route-size-exempt.json", import.meta.url), "utf8"),
);

const apiRouteSizeGuard = {
  files: ["src/app/api/**/route.ts", "src/app/api/**/_actions/**/*.ts"],
  ignores: [
    "src/app/api/**/__tests__/**",
    "src/app/api/**/*.test.ts",
    ...routeSizeExempt.exempt.map((entry) => literalGlob(entry.file)),
  ],
  rules: {
    "max-lines": ["error", { max: ROUTE_MAX_LINES, skipBlankLines: true, skipComments: true }],
  },
};

// ─── Round-creating transaction guard ──────────────────────────────────────
// docs/plans/entropy-refactoring-round-2.md, Issue 2: every round-creating
// transaction goes through persistGeneratedRound
// (src/lib/pairing/round-generation/persist-round.ts). The files that keep a
// transaction for another purpose (with why) live in one JSON file, which
// src/lib/pairing/round-generation/__tests__/transaction-guard.test.ts also
// reads. The selector is any `$transaction` member access (a call, `.bind`,
// an alias, `db["$transaction"]`). Flat config replaces a rule's options for
// files matched by a later block, so this block repeats the tournament-type
// selectors.
const transactionGuardLists = JSON.parse(
  readFileSync(new URL("./src/lib/pairing/round-generation/transaction-guard.json", import.meta.url), "utf8"),
);

const roundTransactionGuard = {
  files: ["src/lib/pairing/round-generation/*.ts"],
  ignores: [
    "src/lib/pairing/round-generation/persist-round.ts",
    ...Object.keys(transactionGuardLists.exempt),
  ],
  rules: {
    "no-restricted-syntax": [
      "error",
      ...typeClassificationSelectors,
      {
        selector: "MemberExpression[property.name='$transaction'], MemberExpression[property.value='$transaction']",
        message:
          "Create rounds through persistGeneratedRound (round-generation/persist-round.ts); a transaction for another purpose is listed with its reason in round-generation/transaction-guard.json.",
      },
    ],
  },
};

// ─── Client raw-fetch guard ────────────────────────────────────────────────
// docs/plans/maintainability-refactoring.md, Issue 5: client code calls this
// app's API through apiFetch() from @/lib/client/api-fetch (conventions:
// src/components/CLAUDE.md, "Client data access"). A dedicated rule rather
// than another no-restricted-syntax selector: flat config would REPLACE the
// tournament-type selectors' options in these files.
//
// What counts as a raw call comes from src/lib/client/raw-fetch-seam.mjs,
// shared with src/lib/client/__tests__/raw-fetch-sweep.test.ts: a call of the
// global fetch (`fetch(…)`, `window|globalThis|self.fetch(…)`), unless the
// bare `fetch` it calls is bound by a function parameter (plain or
// destructured) — an injected seam. A module/block-level `const fetch`, an
// import or a function named fetch does not silence it.
//
// Error in every client file. The only exemption is
// `// eslint-disable-next-line client-api/no-raw-fetch -- <reason>`; every file
// carrying one is listed in src/lib/client/__tests__/raw-fetch-exemptions.json
// (the test fails when the two disagree).
function fetchBindingKind(context, node) {
  for (let scope = context.sourceCode.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get("fetch");
    if (!variable || variable.defs.length === 0) continue;
    const def = variable.defs[0];
    switch (def.type) {
      case "Parameter": {
        const direct = def.node.params.some(
          (p) => p === def.name || (p.type === "AssignmentPattern" && p.left === def.name),
        );
        return direct ? "parameter" : "destructured-parameter";
      }
      case "ImportBinding":
        return "import";
      case "FunctionName":
        return "function";
      case "ClassName":
        return "class";
      case "CatchClause":
        return "catch";
      default:
        return "variable";
    }
  }
  return "global";
}

const noRawFetch = {
  meta: {
    type: "suggestion",
    messages: {
      raw: "Use apiFetch() from @/lib/client/api-fetch (src/components/CLAUDE.md, \"Client data access\").",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        if (callee.type === "Identifier" && callee.name === "fetch") {
          if (!isInjectedFetchSeam(fetchBindingKind(context, callee))) context.report({ node, messageId: "raw" });
          return;
        }
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property.type === "Identifier" &&
          callee.property.name === "fetch" &&
          callee.object.type === "Identifier" &&
          GLOBAL_FETCH_OBJECTS.includes(callee.object.name)
        ) {
          context.report({ node, messageId: "raw" });
        }
      },
    };
  },
};

const clientRawFetchGuard = {
  files: ["src/components/**/*.{ts,tsx}", "src/app/**/*.{ts,tsx}"],
  ignores: ["src/app/api/**", "**/__tests__/**", "**/*.test.*"],
  plugins: { "client-api": { rules: { "no-raw-fetch": noRawFetch } } },
  rules: { "client-api/no-raw-fetch": "error" },
};

// ─── Slot → entrant id guard ───────────────────────────────────────────────
// docs/plans/entropy-refactoring-round-2.md, Issue 5: a slot's entrant id is
// read through slotEntrantId() (and a slot row's entrant columns written
// through slotEntrantRef()) from @/lib/stages/slot-entrant only. A dedicated
// rule (src/lib/stages/slot-entrant-lint.mjs) rather than another
// no-restricted-syntax selector: flat config would REPLACE the tournament-type
// selectors' options in these files. Exempt: the definition itself and tests.
// A site that must read the ids differently disables the rule on its line with
// a reason (today: src/lib/standings/bracket-ranks.ts, reversed precedence).
const slotEntrantGuard = {
  files: ["src/**/*.{ts,tsx}"],
  ignores: ["src/lib/stages/slot-entrant.ts", "src/generated/**", "**/__tests__/**", "**/*.test.*"],
  plugins: { "stage-scope": slotEntrantPlugin },
  rules: { "stage-scope/no-hand-written-slot-entrant": "error" },
};

// ─── Tournament status → completion clock guard ─────────────────────────────
// Final review of docs/plans/entropy-refactoring-round-2.md, finding 3: a
// tournament.update / updateMany whose data literal writes `status` writes
// `completedAt` in the same data (`completedAt: null` or
// `...completedAtFor(status)`), so the completion mail's clock never outlives
// the status it belongs to. A dedicated rule
// (src/lib/tournament-status-lint.mjs) for the same reason as the slot guard.
// A writer that must not write the clock disables the rule on its line with
// a reason (today: the round generation's SETUP → IN_PROGRESS writes).
const tournamentStatusGuard = {
  files: ["src/**/*.{ts,tsx}"],
  ignores: ["src/generated/**", "**/__tests__/**", "**/*.test.*"],
  plugins: { "tournament-status": tournamentStatusPlugin },
  rules: { "tournament-status/completed-at-with-status": "error" },
};

// ─── Offline profile seams ──────────────────────────────────────────────────
// docs/plans/offline-single-binary.md, isolation rule 2: outside the offline
// folders only the files of src/lib/offline/seams.json (each with its reason)
// import the offline profile's code; a listed file that stops importing it is
// reported too. A dedicated rule (src/lib/offline/seams-lint.mjs) for the same
// reason as the slot guard. Tests are exempt.
const offlineSeams = JSON.parse(readFileSync(new URL("./src/lib/offline/seams.json", import.meta.url), "utf8")).seams;
const offlineSeamsGuard = {
  files: ["src/**/*.{ts,tsx,mjs}"],
  ignores: ["src/generated/**", "**/__tests__/**", "**/*.test.*"],
  plugins: { offline: offlineSeamsPlugin },
  rules: { "offline/seams": ["error", { seams: offlineSeams }] },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // Every other build directory: the production builds of an e2e run
    // (e2e/run.sh --start-server, any NEXT_DIST_DIR; .next-e2e,
    // .next-e2e-offline) and the offline build's .next-offline.
    ".next-*/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Claude Code worktrees live inside the repo; linting them from the primary
    // checkout re-lints their node_modules/generated output (thousands of errors).
    ".claude/worktrees/**",
  ]),
  {
    // Playwright fixtures use a `use` parameter that is not React's `use` hook.
    files: ["e2e/**/*.{ts,tsx}"],
    rules: {
      "react-hooks/rules-of-hooks": "off",
    },
  },
  typeClassificationGuard,
  apiRouteHelperGuard,
  apiRouteSizeGuard,
  roundTransactionGuard,
  clientRawFetchGuard,
  slotEntrantGuard,
  tournamentStatusGuard,
  offlineSeamsGuard,
]);

export default eslintConfig;
