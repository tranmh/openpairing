# API route helpers — sweep guide

> **Status: COMPLETED.** Every route under `src/app/api` uses the helpers in `src/lib/api/route.ts`. The only exemptions are `auth/[...nextauth]`, `mcp` and `health`; their reasons are in `src/app/api/__tests__/route-helper-exempt.json`.

This was the working guide for sweep batches B1–B8 of `docs/plans/maintainability-refactoring.md`, Issue 2. Its lasting parts now live in **`src/app/api/CLAUDE.md`**: the handler shape, guard unwrapping, body parsing and validation, error mapping (`onError`, `validation`, `details: false`), the Prisma helpers, the status rules, the dynamic-marker rule, the hazards and the test notes. Approved behaviour changes, deviations from the design, and follow-ups are recorded in the plan.

Many route tests cite this file as the source of the approved behaviour changes. The contract they describe is now maintained in `src/app/api/CLAUDE.md`.
