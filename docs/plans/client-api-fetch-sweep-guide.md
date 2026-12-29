# Client `apiFetch` sweep guide

> **Status: COMPLETED.** Issue 5 / E2 of
> [maintainability-refactoring.md](maintainability-refactoring.md) converted every
> raw `fetch(` call in `src/components/**` and the client files of `src/app/**`
> (about 194 call sites in 89 files) to `apiFetch` with no functional change.

What lives where now:

- How to call the API from client code, how to choose `parse` / `errorBody`, where
  requests, decisions and state go: `src/components/CLAUDE.md`, "Client data access
  and component structure".
- The helper and its contract: `src/lib/client/api-fetch.ts` (header comment) and
  `src/lib/client/__tests__/api-fetch.test.ts`.
- The guard: `client-api/no-raw-fetch` in `eslint.config.mjs`, error in every client
  file, with the raw-call definition shared with its test through
  `src/lib/client/raw-fetch-seam.mjs`. The only exemptions are the
  `eslint-disable-next-line` comments listed in
  `src/lib/client/__tests__/raw-fetch-exemptions.json` (today the two defaults of
  injected fetch seams).
- The source-text tests that read client files: [client-refactor-source-text-tests.md](client-refactor-source-text-tests.md).

The full call-site survey, the before/after patterns and the per-batch notes this
guide held during the sweep are in the git history of this file (the last full
version is the parent of the commit that reduced it to this note).
