// Ingest sync is OPT-IN (unlike the rating-list crons which are opt-out).
// Rationale: ingest reaches out to third-party services and only does useful
// work once an operator has configured feeds, so it should not start fetching
// on every deployment by surprise. Enable with INGEST_SYNC_ENABLED="true".
export function isIngestSyncEnabled(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
): boolean {
  return (env.INGEST_SYNC_ENABLED ?? "").trim().toLowerCase() === "true";
}
