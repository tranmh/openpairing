---
name: add-api-route
description: Use when adding a new REST endpoint under src/app/api/. Covers Zod validation, ownership check, error shape, i18n keys, and tests. TRIGGER on tasks like "add an endpoint", "expose <X> via API", "new route under /api/...".
---

# Add an API route

## Steps

1. **Pick the path.** Under `src/app/api/<resource>/route.ts` (or `[id]/route.ts` for dynamic segments).

2. **Schema first.** Either reuse an existing Zod schema from `src/lib/validations/` or co-locate a new one there. Don't inline a schema in the route file — the same schema is reused by forms via `@hookform/resolvers`.

3. **Route handler shape.** Wrap the handler in `route()` from `@/lib/api/route` (conventions: `src/app/api/CLAUDE.md`):
   ```ts
   import { NextResponse } from "next/server";
   import { requireTournamentAccess } from "@/lib/auth-helpers";
   import { authed, parseBody, route } from "@/lib/api/route";
   import { mySchema } from "@/lib/validations/my-schema";

   type Params = { id: string };

   export const POST = route<Params>(
     "POST /api/tournaments/[id]/my-resource",
     { ns: "common" },
     async (request, { id }) => {
       // Guard first; a failed guard exits with its own 401/403/404.
       const { session } = authed(await requireTournamentAccess(id));

       // Malformed JSON → 400 apiError.invalidJson;
       // failed schema → 400 { error: common.validationFailed, details: <Zod issues> }.
       const body = await parseBody(request, mySchema, { ns: "common", key: "validationFailed" });

       // do the work via a pure function from src/lib/

       return NextResponse.json({ ok: true }, { status: 201 });
     },
   );
   ```
   No `try/catch`: `route()` answers a thrown `ZodError` with 400, an `ApiError` with its status, and anything else with the admin-alerting 500 (`errorResponse`). Map route-specific errors with the `onError` option, and use `isUniqueViolation(err)` / `isRecordNotFound(err)` for Prisma P2002 / P2025. A GET that exports `revalidate` but must run on every request also needs `export const dynamic = "force-dynamic"`.

4. **Authorization tier.**
   - Tournament-scoped resources → `authed(await requireTournamentAccess(tournamentId))` (mutations) or `requireTournamentReadAccess` (GETs foreign arbiters may view); second-step guards (`requireConfigPermission`, `requireOwnerPermission`) → `pass(await …)`
   - Non-tournament resources → role check via `canManageTournaments(role)` (or `checkOwnership()` for owner-or-admin)
   - SUPER_ADMIN-only paths (`/api/admin/system`, destructive jobs, role promotion) → explicit role check, no helper shortcut

5. **i18n error keys.** Author the key in `messages/de.json` and `messages/en.json` under the route's namespace (`common`, `apiError`, `tournamentApi`, …), then propagate it to all 31 locale bundles (`messages/*.json`) — the i18n parity test (`src/i18n/__tests__/translations.test.ts`) fails if any bundle is missing a key. Pass helper messages as object literals (`{ ns: "tournamentApi", key: "x" }`); resolve other messages via `await getTranslations("<ns>")`.

6. **Tests.** Playwright API spec at `e2e/tests/api/<feature>/<route>.spec.ts`. Cover:
   - Happy path (200/201)
   - Validation failure (400 with `details`) and malformed JSON (400; add the route to `e2e/tests/api/route-contract/malformed-json.spec.ts`)
   - Unauthorized (401)
   - Forbidden (403)
   - Not found (404)
   - For mutating routes: idempotency / double-submit if relevant

7. **MCP catalogue.** **New route ⇒ add it to `src/lib/mcp/api-catalog.ts` (or `EXCLUDED_ROUTES` with a reason); destructive ⇒ also `isDestructiveApiRoute()` in `src/lib/api-token/scope.ts`. The completeness test (`src/lib/mcp/__tests__/api-catalog-completeness.test.ts`) fails otherwise.** A curated MCP tool is optional; see `src/lib/mcp/CLAUDE.md`.

8. **Verify.**
   ```bash
   npx vitest run src/lib/mcp   # catalogue completeness + registry
   npm run test:e2e:api
   npm run lint
   ```

## See also

- `src/app/api/CLAUDE.md` — per-route checklist, error mapping, hazards
- `src/lib/api/route.ts` — the route helpers
- `src/lib/auth-helpers.ts` — helpers
- `src/lib/mcp/api-catalog.ts`, `src/lib/api-token/scope.ts` — MCP catalogue + token route classification
- `messages/*.json` — 31 i18n bundles (author in `de.json` + `en.json`, propagate to all; see `src/i18n/config.ts`)
