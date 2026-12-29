// Admin MCP tools (docs/plans/mcp-full-surface.md B3 "Admin"). Wrap
// /api/admin/**: user accounts (admin tier), background jobs (admin tier,
// backup-purge super_admin), system status and ingest feeds (super_admin).
//
// Tiers: `admin` / `super_admin` per B1. Every GET tool carries
// `annotations.readOnlyHint: true`, which lets a READ-scope admin token pass
// the gate (context.ts tierFailure) the way REST `requireAdmin` does.
// Destructive routes (scope.ts) — POST user (credential creation), PATCH user
// (role change), DELETE user, reset-password, DELETE ingest feed, POST
// backup-purge — are DERIVED: requireToolAccess additionally asks
// for `allowDestructive`, so these tools keep their admin tier and set
// `destructiveHint`. The REST layer stays the authority for the finer rules
// (only SUPER_ADMIN grants/removes the admin tier, no self-delete, …).

import { z } from "zod";
import { adminUserCreateSchema, adminUserPatchSchema } from "@/lib/validations/admin-user";
import { fideSyncJobSchema, percentileBackfillSchema } from "@/lib/validations/admin-jobs";
import { ingestFeedCreateSchema, ingestFeedUpdateSchema } from "@/lib/validations/ingest-feed";
import { ApiCallError, type CallApiOptions } from "../api-client";
import { requireTier } from "../context";
import { fill, qs } from "../http";
import { apiErrorResult, apiResult, errorResult, type ApiResultOptions } from "../result";
import { defineTool, type McpContext, type McpTier, type RestRef, type ToolDefinition } from "../types";

const USERS = "/api/admin/users";
const USER = "/api/admin/users/{id}";
const USER_RESET_PASSWORD = "/api/admin/users/{id}/reset-password";
const JOBS = "/api/admin/jobs";
const JOB = "/api/admin/jobs/{id}";
const SYSTEM = "/api/admin/system";
const FEEDS = "/api/admin/ingest-feeds";
const FEED = "/api/admin/ingest-feeds/{id}";
const FEED_SYNC = "/api/admin/ingest-feeds/{id}/sync";

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

const userId = z.string().trim().min(1).describe("User id from list_users");
const feedId = z.string().trim().min(1).describe("Ingest feed id from list_ingest_feeds");

/** JobRun.kind values (prisma/schema.prisma). */
export const JOB_RUN_KINDS = [
  "DWZ_SYNC",
  "FIDE_SYNC",
  "DB_BACKUP",
  "BACKUP_PURGE",
  "CLUB_REFRESH",
  "RANKING_REFRESH",
  "PERCENTILE_BACKFILL",
  "MILESTONE_BACKFILL",
  "INGEST_SYNC",
  "INGEST_BACKFILL",
  "BROADCAST_POLL",
  "PLAYER_SPLIT",
] as const;

/**
 * `run_admin_job` kinds → POST route + required tier. backup-purge is NOT
 * here: it is super_admin + destructive and has its own tool (purge_backups)
 * so the derived destructive gate does not taint the other kinds. The four
 * refresh/backfill routes run
 * synchronously and answer with their result, the four `jobs/*` routes start a
 * background job and answer 202 `{ id }` (follow it with get_job).
 */
export const ADMIN_JOBS = {
  "dwz-sync": { path: "/api/admin/jobs/dwz-sync", tier: "admin" },
  "fide-sync": { path: "/api/admin/jobs/fide-sync", tier: "admin" },
  "db-backup": { path: "/api/admin/jobs/db-backup", tier: "admin" },
  "clubs-refresh": { path: "/api/admin/clubs/refresh", tier: "admin" },
  "rankings-refresh": { path: "/api/admin/rankings/refresh", tier: "admin" },
  "milestones-backfill": { path: "/api/admin/milestones/backfill", tier: "admin" },
  "percentiles-backfill": { path: "/api/admin/percentiles/backfill", tier: "admin" },
} as const satisfies Record<string, { path: string; tier: McpTier }>;

export type AdminJobKind = keyof typeof ADMIN_JOBS;
const ADMIN_JOB_KINDS = Object.keys(ADMIN_JOBS) as [AdminJobKind, ...AdminJobKind[]];

/** Default number of output lines get_job returns (the tail). */
export const JOB_OUTPUT_TAIL_LINES = 200;

type ApiReq = Omit<CallApiOptions, "auth" | "locale" | "clientIp" | "signal">;

async function call(ctx: McpContext, req: ApiReq, opts: ApiResultOptions = {}) {
  try {
    return apiResult(await ctx.callApi(req), { restPath: req.path, restMethod: req.method, ...opts });
  } catch (err) {
    if (err instanceof ApiCallError) return apiErrorResult(err);
    throw err;
  }
}

/** Keep only the last `lines` lines of a job run's `output` (pure, tolerant). */
export function tailJobOutput(run: unknown, lines: number): unknown {
  if (!run || typeof run !== "object" || Array.isArray(run)) return run;
  const r = run as Record<string, unknown>;
  if (typeof r.output !== "string") return run;
  const all = r.output.split("\n");
  if (all.length <= lines) return run;
  return {
    ...r,
    output: all.slice(-lines).join("\n"),
    outputTruncated: true,
    outputTotalLines: all.length,
  };
}

/** Client-side filter for list_users (the route returns every account). */
export function filterUsers(json: unknown, opts: { search?: string; role?: string }): unknown {
  if (!opts.search && !opts.role) return json;
  if (!json || typeof json !== "object" || !Array.isArray((json as { users?: unknown }).users)) return json;
  const needle = opts.search?.trim().toLowerCase();
  const users = ((json as { users: unknown[] }).users).filter((u) => {
    if (!u || typeof u !== "object") return false;
    const user = u as { name?: unknown; email?: unknown; role?: unknown };
    if (opts.role && user.role !== opts.role) return false;
    if (needle) {
      const hay = `${typeof user.name === "string" ? user.name : ""} ${typeof user.email === "string" ? user.email : ""}`;
      if (!hay.toLowerCase().includes(needle)) return false;
    }
    return true;
  });
  return { ...(json as object), users };
}

const percentilesOptions = z
  .object({
    recompute: percentileBackfillSchema.shape.recompute.describe("Rebuild already-populated months too"),
    // percentileBackfillSchema.until is z.coerce.date(), which JSON Schema
    // cannot express; take the ISO string and validate it with that schema.
    until: z.string().trim().min(1).optional().describe("ISO date/time: only months strictly before it"),
  })
  .describe("percentiles-backfill only");

const runAdminJobInput = z.object({
  kind: z.enum(ADMIN_JOB_KINDS).describe("Which admin job to run"),
  options: z
    .object({
      fideSync: fideSyncJobSchema.optional().describe("fide-sync only (required there): which FIDE list"),
      percentilesBackfill: percentilesOptions.optional(),
    })
    .optional()
    .describe("Per-kind options"),
});
type RunAdminJobArgs = z.infer<typeof runAdminJobInput>;

const updateUserInput = adminUserPatchSchema.extend({ userId });
const updateFeedInput = ingestFeedUpdateSchema.extend({ feedId });

const JOB_REST: RestRef[] = Object.values(ADMIN_JOBS).map((j) => ({ method: "POST", path: j.path }));

export const tools: ToolDefinition[] = [
  // ── Users ─────────────────────────────────────────────────────────────
  defineTool({
    name: "list_users",
    title: "List users",
    description:
      "All user accounts (id, email, name, role, isSystemAdmin, createdAt), oldest first. Optional client-side `search` (name/e-mail substring) and `role` filters. Admin tier; read-only.",
    group: "admin",
    profile: "full",
    tier: "admin",
    inputSchema: {
      search: z.string().trim().min(1).optional().describe("Case-insensitive substring of name or e-mail"),
      role: adminUserCreateSchema.shape.role.optional().describe("Only users with this role"),
    },
    rest: [{ method: "GET", path: USERS }],
    annotations: READ_ONLY,
    handler: async (args: { search?: string; role?: string }, ctx) =>
      call(ctx, { method: "GET", path: USERS }, { trim: (json) => filterUsers(json, args) }),
  }),
  defineTool({
    name: "create_user",
    title: "Create user",
    description:
      "Create an account with a random temporary password (returned once as `tempPassword`; the user must change it at first login). Granting ADMIN/SUPER_ADMIN needs a SUPER_ADMIN token (else 403). Duplicate e-mail → 409. Creates a credential: needs allowDestructive. Audit-logged.",
    group: "admin",
    profile: "full",
    tier: "admin",
    inputSchema: adminUserCreateSchema,
    rest: [{ method: "POST", path: USERS }],
    annotations: { ...DESTRUCTIVE, idempotentHint: false },
    handler: async (args: z.infer<typeof adminUserCreateSchema>, ctx) =>
      call(ctx, { method: "POST", path: USERS, body: args }),
  }),
  defineTool({
    name: "update_user",
    title: "Update user",
    description:
      "Change a user's name and/or role. Moving a user into or out of ADMIN/SUPER_ADMIN needs a SUPER_ADMIN token; own role and the last admin cannot be changed (400). Role changes are credential effects: needs allowDestructive. Audit-logged.",
    group: "admin",
    profile: "full",
    tier: "admin",
    inputSchema: updateUserInput,
    rest: [{ method: "PATCH", path: USER }],
    annotations: { ...DESTRUCTIVE, idempotentHint: true },
    handler: async (args: z.infer<typeof updateUserInput>, ctx) => {
      const { userId: id, ...body } = args;
      return call(ctx, { method: "PATCH", path: fill(USER, { id }), body });
    },
  }),
  defineTool({
    name: "delete_user",
    title: "Delete user",
    description:
      "DESTRUCTIVE: delete a user account. Refused (400/403) for yourself, the system admin, the last ADMIN, users who still own tournaments, and admin-tier accounts unless the token is SUPER_ADMIN. Needs an admin token with allowDestructive. Audit-logged.",
    group: "admin",
    profile: "full",
    tier: "admin",
    inputSchema: { userId },
    rest: [{ method: "DELETE", path: USER }],
    annotations: { ...DESTRUCTIVE, idempotentHint: true },
    handler: async (args: { userId: string }, ctx) =>
      call(ctx, { method: "DELETE", path: fill(USER, { id: args.userId }) }),
  }),
  defineTool({
    name: "reset_user_password",
    title: "Reset user password",
    description:
      "DESTRUCTIVE: start a password reset for another user: e-mails a reset link, or returns it as `fallbackUrl` when SMTP is not configured. Not yourself; admin-tier targets need SUPER_ADMIN. Needs allowDestructive. Audit-logged.",
    group: "admin",
    profile: "full",
    tier: "admin",
    inputSchema: { userId },
    rest: [{ method: "POST", path: USER_RESET_PASSWORD }],
    annotations: { ...DESTRUCTIVE, openWorldHint: true },
    handler: async (args: { userId: string }, ctx) =>
      call(ctx, { method: "POST", path: fill(USER_RESET_PASSWORD, { id: args.userId }) }),
  }),

  // ── Jobs ──────────────────────────────────────────────────────────────
  defineTool({
    name: "list_jobs",
    title: "List job runs",
    description:
      "Recent background job runs, newest first (kind, trigger MANUAL/CRON, status RUNNING/SUCCESS/FAILED, start/finish, error, metadata, who triggered). Optional `kind` filter and `limit` (1-200, default 50). Admin tier; read-only.",
    group: "admin",
    profile: "core",
    tier: "admin",
    inputSchema: {
      kind: z.enum(JOB_RUN_KINDS).optional().describe("Only runs of this kind"),
      limit: z.number().int().min(1).max(200).optional().describe("Max runs (default 50)"),
    },
    rest: [{ method: "GET", path: JOBS }],
    annotations: READ_ONLY,
    handler: async (args: { kind?: string; limit?: number }, ctx) =>
      call(ctx, { method: "GET", path: JOBS, query: qs({ kind: args.kind, limit: args.limit }) }),
  }),
  defineTool({
    name: "get_job",
    title: "Get job run",
    description:
      "One job run with the tail of its output (live buffer while RUNNING). Returns the last `tailLines` lines (default 200) and marks `outputTruncated`; `verbose: true` returns the full output. Admin tier; read-only.",
    group: "admin",
    profile: "core",
    tier: "admin",
    inputSchema: {
      jobId: z.string().trim().min(1).describe("Job run id (from list_jobs or run_admin_job)"),
      tailLines: z.number().int().min(1).max(5000).optional().describe("Output lines to keep (default 200)"),
      verbose: z.boolean().optional().describe("true → full output"),
    },
    rest: [{ method: "GET", path: JOB }],
    annotations: READ_ONLY,
    handler: async (args: { jobId: string; tailLines?: number; verbose?: boolean }, ctx) =>
      call(
        ctx,
        { method: "GET", path: fill(JOB, { id: args.jobId }) },
        args.verbose ? {} : { trim: (json) => tailJobOutput(json, args.tailLines ?? JOB_OUTPUT_TAIL_LINES) },
      ),
  }),
  defineTool({
    name: "run_admin_job",
    title: "Run admin job",
    description:
      "Start an admin job: dwz-sync, fide-sync (options.fideSync.type), db-backup (background, 202 {id} → get_job); clubs-refresh, rankings-refresh, milestones-backfill, percentiles-backfill (options.percentilesBackfill) run inline and return their result. Purging old backups is a separate tool (purge_backups).",
    group: "admin",
    profile: "core",
    tier: "admin",
    inputSchema: runAdminJobInput,
    rest: JOB_REST,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    handler: async (args: RunAdminJobArgs, ctx) => {
      const job = ADMIN_JOBS[args.kind];
      const denied = requireTier(ctx, job.tier);
      if (denied) return denied;

      let body: Record<string, unknown> | undefined;
      if (args.kind === "fide-sync") {
        const fide = fideSyncJobSchema.safeParse(args.options?.fideSync);
        if (!fide.success) {
          return errorResult(
            'kind "fide-sync" needs options.fideSync.type (FIDE_STANDARD | FIDE_RAPID | FIDE_BLITZ).',
            { code: "invalidOptions", kind: args.kind },
          );
        }
        body = fide.data;
      } else if (args.kind === "percentiles-backfill") {
        const opts = args.options?.percentilesBackfill ?? {};
        const checked = percentileBackfillSchema.safeParse(opts);
        if (!checked.success) {
          return errorResult("options.percentilesBackfill.until must be an ISO date/time.", {
            code: "invalidOptions",
            kind: args.kind,
          });
        }
        body = {};
        if (opts.recompute !== undefined) body.recompute = opts.recompute;
        if (opts.until !== undefined) body.until = opts.until;
      }
      return call(ctx, { method: "POST", path: job.path, ...(body ? { body } : {}) });
    },
  }),

  defineTool({
    name: "purge_backups",
    title: "Purge old backups",
    description:
      "Start the backup-purge job that deletes old database backups according to the retention policy (background, 202 {id} → get_job). SUPER_ADMIN only and irreversible: the token needs allowDestructive.",
    group: "admin",
    profile: "full",
    tier: "super_admin",
    inputSchema: z.object({}),
    rest: [{ method: "POST", path: "/api/admin/jobs/backup-purge" }],
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    handler: async (_args: Record<string, never>, ctx) =>
      call(ctx, { method: "POST", path: "/api/admin/jobs/backup-purge" }),
  }),

  // ── System ────────────────────────────────────────────────────────────
  defineTool({
    name: "get_system_status",
    title: "Get system status",
    description:
      "System health for SUPER_ADMIN: database connectivity, last migration, latest DWZ-sync / DB-backup / backup-purge runs, and which configuration variables are set (presence only, never values). Read-only.",
    group: "admin",
    profile: "full",
    tier: "super_admin",
    inputSchema: {},
    rest: [{ method: "GET", path: SYSTEM }],
    annotations: READ_ONLY,
    handler: async (_args: Record<string, never>, ctx) => call(ctx, { method: "GET", path: SYSTEM }),
  }),

  // ── Ingest feeds (SUPER_ADMIN) ──────────────────────────────────────
  defineTool({
    name: "list_ingest_feeds",
    title: "List ingest feeds",
    description:
      "External tournament ingest feeds the cron polls (TRF_URL, LICHESS, CHESS_RESULTS, OPENPAIRING_JSON): source, ref, mode, status, interval, publish/rated flags, owner. SUPER_ADMIN; read-only.",
    group: "admin",
    profile: "full",
    tier: "super_admin",
    inputSchema: {},
    rest: [{ method: "GET", path: FEEDS }],
    annotations: READ_ONLY,
    handler: async (_args: Record<string, never>, ctx) => call(ctx, { method: "GET", path: FEEDS }),
  }),
  defineTool({
    name: "create_ingest_feed",
    title: "Create ingest feed",
    description:
      "Add an ingest feed: source + ref (tournament URL / Lichess id for SINGLE, team id for ENUMERATE). Starts PAUSED unless status ACTIVE; intervalMinutes 5-10080. Ingested tournaments are published only with publishOnIngest. SUPER_ADMIN.",
    group: "admin",
    profile: "full",
    tier: "super_admin",
    inputSchema: ingestFeedCreateSchema,
    rest: [{ method: "POST", path: FEEDS }],
    annotations: { ...WRITE, openWorldHint: true },
    handler: async (args: z.infer<typeof ingestFeedCreateSchema>, ctx) =>
      call(ctx, { method: "POST", path: FEEDS, body: args }),
  }),
  defineTool({
    name: "update_ingest_feed",
    title: "Update ingest feed",
    description:
      "Change an ingest feed. Send the full desired config: the route resets an omitted mode, status, intervalMinutes, publishOnIngest, ratedFide or ratedNational to its default (SINGLE, PAUSED, 60, false). SUPER_ADMIN.",
    group: "admin",
    profile: "full",
    tier: "super_admin",
    inputSchema: updateFeedInput,
    rest: [{ method: "PATCH", path: FEED }],
    annotations: { ...WRITE, idempotentHint: true },
    handler: async (args: z.infer<typeof updateFeedInput>, ctx) => {
      const { feedId: id, ...body } = args;
      return call(ctx, { method: "PATCH", path: fill(FEED, { id }), body });
    },
  }),
  defineTool({
    name: "delete_ingest_feed",
    title: "Delete ingest feed",
    description:
      "DESTRUCTIVE: delete an ingest feed (already ingested tournaments stay). SUPER_ADMIN with allowDestructive.",
    group: "admin",
    profile: "full",
    tier: "super_admin",
    inputSchema: { feedId },
    rest: [{ method: "DELETE", path: FEED }],
    annotations: { ...DESTRUCTIVE, idempotentHint: true },
    handler: async (args: { feedId: string }, ctx) =>
      call(ctx, { method: "DELETE", path: fill(FEED, { id: args.feedId }) }),
  }),
  defineTool({
    name: "sync_ingest_feed",
    title: "Sync ingest feed",
    description:
      "Run one ingest feed now as a background job (202 { jobId }; follow with get_job). Fetches from the external source. SUPER_ADMIN.",
    group: "admin",
    profile: "full",
    tier: "super_admin",
    inputSchema: { feedId },
    rest: [{ method: "POST", path: FEED_SYNC }],
    annotations: { ...WRITE, openWorldHint: true },
    handler: async (args: { feedId: string }, ctx) =>
      call(ctx, { method: "POST", path: fill(FEED_SYNC, { id: args.feedId }) }),
  }),
];
