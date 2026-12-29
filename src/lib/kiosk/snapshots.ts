/**
 * The kiosk snapshot API (see ./index.ts), re-exported under the path every
 * production importer uses. Tests replace it with `vi.mock("@/lib/kiosk/snapshots")`
 * (the snapshot routes, the bracket page, the public JSON export, the landing
 * loaders): keep importing the builders from here, not from their own modules,
 * or those mocks stop intercepting.
 */
export * from "./index";
