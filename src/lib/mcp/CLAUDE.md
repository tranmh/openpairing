# src/lib/mcp — MCP server (`/api/mcp`)

Every app feature as an MCP tool. Tools never touch business logic directly: they call the REST route handlers over loopback HTTP with the caller's API token, so REST stays the single enforcement point (auth, validation, audit, auto-backup, error shape). User docs: `docs/mcp-endpoint.md`. Design + history: `docs/plans/mcp-full-surface.md`.

## Module map

- `src/app/api/mcp/route.ts` — transport shell: one memoised `createMcpHandler` per profile, wrapped in `withMcpAuth(…, { required: false })`. Must stay at `api/mcp/route.ts`: mcp-handler's `basePath: "/api"` answers only the exact path `/api/mcp`.
- `server.ts` — the one registration loop: `runTool` = `buildContext` → `requireToolAccess` → rate limit → handler; `ApiCallError` → `apiErrorResult`.
- `registry.ts` — `ALL_TOOLS`, `selectTools(profile)`, `profileFromRequest` (`?profile=` → `MCP_TOOL_PROFILE` → `core`), invariants, `toolsListPayload`.
- `tools/<group>.ts` — one module per `ToolGroup`, each `export const tools: ToolDefinition[]`. `tools.ts` (top level) holds the seven DB-direct public tool bodies wrapped by `tools/public.ts`.
- `api-catalog.ts` — every REST (method, path) as `API_CATALOG` (tier, body schema, curated tools) or `EXCLUDED_ROUTES` (reason). Backs `call_api` / `list_api_routes`.
- `api-client.ts` — `callApi` loopback dispatcher (`INTERNAL_API_BASE_URL`, 55 s timeout, 8 MB caps, only the `NEXT_LOCALE` cookie forwarded).
- `context.ts` — `buildContext`, tier ladder (`tierFailure`, `requireTier`, `requireToolAccess`), locale/IP extraction.
- `result.ts` — `jsonResult`, `textResult`, `fileResult` (4 MB), `errorResult`, `apiResult` (REST → MCP mapping), `apiErrorResult`.
- `http.ts` (`fill`, `apiPath`, `qs`), `trim.ts` (compact tournament/player/round/standings shapes), `rate-limit.ts` (30/min IP, 240/min token), `auth.ts` (`verifyMcpBearer`).
- `resources.ts` (tournament resources delegate to the curated tool handlers), `prompts.ts`, `tool-table.ts` (doc table generator).

## How to add a tool

1. Make sure the REST route exists and is in `API_CATALOG`; add the tool name to the entry's `curated[]`.
2. Add `defineTool({ name, title, description, group, profile, tier, inputSchema, rest, annotations, handler })` to `tools/<group>.ts`.
   - `inputSchema`: a raw shape or `z.object`; reuse the route's schema from `src/lib/validations/` (`schema.extend({ tournamentId })`). No top-level unions/pipes, no `z.date()`.
   - `rest`: every catalogue template the handler calls (`/api/tournaments/{id}/…`, catalogue param names). The two-way mapping test checks `rest[]` ↔ `curated[]`.
   - `tier` ≥ the route's catalogue tier; a destructive route ⇒ tier `destructive` (or admin/super_admin + derived destructive).
   - `annotations.readOnlyHint` ⇔ every `rest[]` is a GET.
   - Description ≤ 400 chars, says which of the seven tournament types it applies to and its side effects.
   - Handler: `apiResult(await ctx.callApi({ method, path: fill(T, …), query, body }), { trim })`. Never branch on tournament type to remap calls — pass REST's 400 through.
3. Add tests in `__tests__/tools/<group>.test.ts`.
4. Regenerate the doc table: `npx tsx scripts/mcp-tool-table.ts --write`.

New REST route without a tool: still add it to `API_CATALOG` (or `EXCLUDED_ROUTES`) — the completeness test fails otherwise; destructive ⇒ also `isDestructiveApiRoute()` in `src/lib/api-token/scope.ts`.

## Invariants (enforced by tests)

- `registry.test.ts` / `registryViolations()`: snake_case unique names, description ≤ 400, `rest[]` non-empty (except `REST_EXEMPT_TOOLS`), rest paths are catalogue templates, tier vs destructive routes, group `public` ⇒ tier `public`, `z.toJSONSchema` succeeds, profile caps (`lean ≤ 100`, `core ≤ 155`), tools/list < 300 KB.
- `api-catalog-completeness.test.ts`: every exported (method, path) of `src/app/api/**/route.ts` is catalogued xor excluded; no stale rows.
- `api-catalog.test.ts`: every tool's `rest[]` resolves to an entry whose `curated[]` lists it, and back.
- `docs-sync.test.ts`: `docs/mcp-endpoint.md` names every tool and carries the current generated table.

## Test helpers (`__tests__/helpers.ts`)

`makeCtx({ auth, responses })` returns an `McpContext` with a recording `calls[]`; responses keyed `"<METHOD> <path>"` (value, queue array or function; unmatched → 404). Builders `json`, `text`, `binary`, `empty`. Token fixtures `TOKENS.{none,player,arbiterRead,arbiterWrite,arbiterDestructive,admin,superAdmin}`. `run(tool, args, ctx)` parses `args` through the tool's `inputSchema` first, exactly like the SDK (so schema defaults apply and invalid args throw); `runRaw` skips that. Also `toolByName`, `resultJson`, `resultText`. `tools/input-defaults.test.ts` pins which tools may inject schema defaults — merge/update tools must not (Zod v4 keeps `.default()` inside `.optional()`; unwrap `ZodDefault` first). Modules importing `@/lib/db` need `vi.mock("@/lib/db", () => ({ db: {} }))`. `server.test.ts` drives a real `McpServer` over `InMemoryTransport`.

E2E: `e2e/tests/api/mcp/*.spec.ts` with `e2e/helpers/mcp.ts` (JSON-RPC/SSE client) and `e2e/helpers/api-token.ts` (`mintApiToken`).

## Commands

```bash
npx vitest run src/lib/mcp
npx tsx scripts/mcp-tool-table.ts [--write]
./e2e/run.sh --driver api -- tests/api/mcp tests/api/api-tokens
```
