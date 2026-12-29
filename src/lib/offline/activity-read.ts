/**
 * The per-account activity log (./activity.ts) as Admin → System and its
 * pages under `/admin/offline/arbiters` show it (docs/plans/offline-arbiter-
 * activity.md, Phase 3; SUPER_ADMIN only, hosted profile only):
 *
 * - `loadArbiterSummary`: every account with a stored row or a status-poll
 *   count, paginated in the database (search on name / email), newest
 *   activity first, with its counts of the last 90 days and in total;
 * - `loadRecentArbiters`: the first page of that list (the card);
 * - `loadArbiterActivity`: one account — summary, installations seen, status
 *   polls per day, the timeline (paginated, filter by kind / outcome) and
 *   which targets still exist;
 * - `activityCsvRows`: the rows of a window (at most `CSV_MAX_WINDOW_DAYS`,
 *   default the last 90 days) as CSV cells, every cell neutralised against
 *   spreadsheet formulas (`csvSafeCell`).
 *
 * The status polls are a day count (`OfflineUserStatDaily`): a day with polls
 * counts as activity at 00:00 UTC of that day.
 */
import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { ACTIVITY_KINDS, ACTIVITY_OUTCOMES, type ActivityKind, type ActivityOutcome } from "./activity";
import { dailyWindowStart, DAILY_WINDOW_DAYS } from "./stats-read";
import { utcDay } from "./stats";
import { getPaginationState } from "@/lib/pagination/pagination-state";

type Client = Pick<PrismaClient, "$queryRaw" | "offlineActivity" | "offlineUserStatDaily" | "user" | "tournament" | "event">;

/** The window of the "last 90 days" counts: the same 90 UTC days as the daily table. */
export const ACTIVITY_WINDOW_DAYS = DAILY_WINDOW_DAYS;
export const SUMMARY_PAGE_SIZE = 25;
export const TIMELINE_PAGE_SIZE = 50;
export const RECENT_ARBITERS = 10;
/** The longest window one CSV download may span (a longer one answers 400). */
export const CSV_MAX_WINDOW_DAYS = 366;
/** The bound of the search text. */
export const SEARCH_MAX = 100;

const DAY_MS = 86_400_000;

export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ArbiterAccount {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface ArbiterCounts {
  /** Distinct installation numbers in the account's rows (all time). */
  installations: number;
  firstAt: Date | null;
  lastAt: Date | null;
  opsTotal: number;
  ops90: number;
  byKind90: Record<ActivityKind, number>;
  refused90: number;
  errors90: number;
  polls90: number;
}

export type ArbiterSummaryRow = ArbiterAccount & ArbiterCounts;

const zeroKinds = (): Record<ActivityKind, number> => Object.fromEntries(ACTIVITY_KINDS.map((k) => [k, 0])) as Record<ActivityKind, number>;

const isKind = (v: string): v is ActivityKind => (ACTIVITY_KINDS as readonly string[]).includes(v);
const isOutcome = (v: string): v is ActivityOutcome => (ACTIVITY_OUTCOMES as readonly string[]).includes(v);

/** A page number from a query value: a positive whole number, else 1. */
export function pageParam(value: unknown): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/** One value of a query parameter (the first of a repeated one), trimmed. */
export function queryParam(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" ? raw.trim() : "";
}

/** A known kind / outcome filter, else none. */
export function kindFilter(value: unknown): ActivityKind | null {
  const v = queryParam(value);
  return isKind(v) ? v : null;
}
export function outcomeFilter(value: unknown): ActivityOutcome | null {
  const v = queryParam(value);
  return isOutcome(v) ? v : null;
}

/** `ILIKE` pattern of a search text: `%`, `_` and `\` match themselves. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Fold the 90-day kind × outcome counts of one account. */
function foldCounts(groups: { kind: string; outcome: string; n: number }[]): Pick<ArbiterCounts, "ops90" | "byKind90" | "refused90" | "errors90"> {
  const byKind90 = zeroKinds();
  let ops90 = 0;
  let refused90 = 0;
  let errors90 = 0;
  for (const g of groups) {
    ops90 += g.n;
    if (isKind(g.kind)) byKind90[g.kind] += g.n;
    if (g.outcome === "refused") refused90 += g.n;
    if (g.outcome === "error") errors90 += g.n;
  }
  return { ops90, byKind90, refused90, errors90 };
}

const accountsCte = Prisma.sql`
  WITH per AS (
    SELECT s."userId", MIN(s.first) AS first, MAX(s.last) AS last, SUM(s.ops)::int AS ops
    FROM (
      SELECT "userId", MIN("at") AS first, MAX("at") AS last, COUNT(*) AS ops FROM "OfflineActivity" GROUP BY "userId"
      UNION ALL
      SELECT "userId", MIN("day")::timestamp AS first, MAX("day")::timestamp AS last, 0 AS ops FROM "OfflineUserStatDaily" GROUP BY "userId"
    ) s
    GROUP BY s."userId"
  )`;

function searchWhere(q: string): Prisma.Sql {
  if (!q) return Prisma.empty;
  const pattern = likePattern(q);
  return Prisma.sql`WHERE (u."name" ILIKE ${pattern} ESCAPE '\\' OR u."email" ILIKE ${pattern} ESCAPE '\\')`;
}

/**
 * The accounts with any recorded activity, newest activity first, one page.
 *
 * Queries: one count and one page query (both aggregate the two tables per
 * account and join `User` for the search), then three grouped reads limited
 * to the page's accounts (kind × outcome of the window, installations, status
 * polls of the window) in parallel — five in all, none loads more than the
 * page's accounts.
 */
export async function loadArbiterSummary(
  client: Client,
  opts: { page?: number; pageSize?: number; q?: string; now?: Date } = {},
): Promise<Paged<ArbiterSummaryRow>> {
  const pageSize = opts.pageSize ?? SUMMARY_PAGE_SIZE;
  const q = (opts.q ?? "").trim().slice(0, SEARCH_MAX);
  const now = opts.now ?? new Date();
  const where = searchWhere(q);
  const [{ total }] = await client.$queryRaw<{ total: number }[]>`
    ${accountsCte}
    SELECT COUNT(*)::int AS total FROM per JOIN "User" u ON u."id" = per."userId" ${where}`;
  const state = getPaginationState(opts.page ?? 1, pageSize, total);
  if (total === 0) return { rows: [], total: 0, page: 1, pageSize, totalPages: 0 };
  const accounts = await client.$queryRaw<{ id: string; name: string; email: string; role: string; first: Date; last: Date; ops: number }[]>`
    ${accountsCte}
    SELECT u."id", u."name", u."email", u."role"::text AS role, per.first, per.last, per.ops
    FROM per JOIN "User" u ON u."id" = per."userId" ${where}
    ORDER BY per.last DESC, u."id"
    LIMIT ${pageSize} OFFSET ${(state.page - 1) * pageSize}`;
  const rows = await countsFor(client, accounts, now);
  return { rows, total, page: state.page, pageSize, totalPages: state.totalPages };
}

async function countsFor(
  client: Client,
  accounts: { id: string; name: string; email: string; role: string; first: Date; last: Date; ops: number }[],
  now: Date,
): Promise<ArbiterSummaryRow[]> {
  const ids = accounts.map((a) => a.id);
  if (ids.length === 0) return [];
  const since = dailyWindowStart(now);
  const [groups, installations, polls] = await Promise.all([
    client.offlineActivity.groupBy({ by: ["userId", "kind", "outcome"], where: { userId: { in: ids }, at: { gte: since } }, _count: { _all: true } }),
    client.offlineActivity.groupBy({ by: ["userId", "installationId"], where: { userId: { in: ids }, installationId: { not: null } } }),
    client.offlineUserStatDaily.groupBy({ by: ["userId"], where: { userId: { in: ids }, kind: "status", day: { gte: since } }, _sum: { count: true } }),
  ]);
  return accounts.map((a) => ({
    id: a.id,
    name: a.name,
    email: a.email,
    role: a.role,
    firstAt: a.first,
    lastAt: a.last,
    opsTotal: Number(a.ops),
    installations: installations.filter((i) => i.userId === a.id).length,
    polls90: polls.find((p) => p.userId === a.id)?._sum.count ?? 0,
    ...foldCounts(groups.filter((g) => g.userId === a.id).map((g) => ({ kind: g.kind, outcome: g.outcome, n: g._count._all }))),
  }));
}

/** The most recently active accounts (the card on Admin → System). */
export async function loadRecentArbiters(client: Client, limit: number = RECENT_ARBITERS, now: Date = new Date()): Promise<ArbiterSummaryRow[]> {
  return (await loadArbiterSummary(client, { page: 1, pageSize: limit, now })).rows;
}

export interface ActivityInstallation {
  installationId: string;
  appVersion: string | null;
  os: string | null;
  firstAt: Date;
  lastAt: Date;
  rows: number;
}

export interface TimelineRow {
  id: string;
  at: Date;
  kind: string;
  outcome: string;
  status: number;
  code: string | null;
  source: string;
  installationId: string | null;
  appVersion: string | null;
  os: string | null;
  device: string | null;
  targetType: string | null;
  targetId: string | null;
  targetName: string | null;
  /** The tournament / event still exists (the page links to it only then). */
  targetExists: boolean;
}

export interface ArbiterActivity {
  /** null: no such account. */
  account: ArbiterAccount | null;
  counts: ArbiterCounts;
  installations: ActivityInstallation[];
  /** Status polls per UTC day of the window, newest first (days with polls only). */
  polls: { day: string; count: number }[];
  timeline: Paged<TimelineRow>;
  filters: { kind: ActivityKind | null; outcome: ActivityOutcome | null };
}

const emptyCounts = (): ArbiterCounts => ({
  installations: 0,
  firstAt: null,
  lastAt: null,
  opsTotal: 0,
  ops90: 0,
  byKind90: zeroKinds(),
  refused90: 0,
  errors90: 0,
  polls90: 0,
});

const minDate = (a: Date | null | undefined, b: Date | null | undefined) => (a && b ? (a < b ? a : b) : (a ?? b ?? null));
const maxDate = (a: Date | null | undefined, b: Date | null | undefined) => (a && b ? (a > b ? a : b) : (a ?? b ?? null));

/**
 * One account's log. Queries: the account; then in parallel the all-time
 * aggregate of its rows, of its poll days, the window's kind × outcome
 * counts, the installations, the window's poll days and the timeline count;
 * then the timeline page; then which of the page's tournaments / events
 * still exist (two `id IN` reads). An unknown account: one query, `account`
 * null.
 */
export async function loadArbiterActivity(
  client: Client,
  userId: string,
  opts: { page?: number; pageSize?: number; kind?: ActivityKind | null; outcome?: ActivityOutcome | null; now?: Date } = {},
): Promise<ArbiterActivity> {
  const pageSize = opts.pageSize ?? TIMELINE_PAGE_SIZE;
  const now = opts.now ?? new Date();
  const filters = { kind: opts.kind ?? null, outcome: opts.outcome ?? null };
  const emptyTimeline: Paged<TimelineRow> = { rows: [], total: 0, page: 1, pageSize, totalPages: 0 };
  const account = await client.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, role: true } });
  if (!account) return { account: null, counts: emptyCounts(), installations: [], polls: [], timeline: emptyTimeline, filters };

  const since = dailyWindowStart(now);
  const timelineWhere: Prisma.OfflineActivityWhereInput = {
    userId,
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.outcome ? { outcome: filters.outcome } : {}),
  };
  const [all, pollSpan, groups, installs, pollDays, total] = await Promise.all([
    client.offlineActivity.aggregate({ where: { userId }, _count: { _all: true }, _min: { at: true }, _max: { at: true } }),
    client.offlineUserStatDaily.aggregate({ where: { userId }, _min: { day: true }, _max: { day: true } }),
    client.offlineActivity.groupBy({ by: ["kind", "outcome"], where: { userId, at: { gte: since } }, _count: { _all: true } }),
    client.offlineActivity.groupBy({
      by: ["installationId", "appVersion", "os"],
      where: { userId, installationId: { not: null } },
      _count: { _all: true },
      _min: { at: true },
      _max: { at: true },
    }),
    client.offlineUserStatDaily.findMany({ where: { userId, kind: "status", day: { gte: since } }, orderBy: { day: "desc" }, select: { day: true, count: true } }),
    client.offlineActivity.count({ where: timelineWhere }),
  ]);

  const state = getPaginationState(opts.page ?? 1, pageSize, total);
  const page =
    total === 0
      ? []
      : await client.offlineActivity.findMany({
          where: timelineWhere,
          orderBy: [{ at: "desc" }, { id: "desc" }],
          skip: (state.page - 1) * pageSize,
          take: pageSize,
        });
  const idsOf = (type: string) => [...new Set(page.filter((r) => r.targetType === type && r.targetId).map((r) => r.targetId as string))];
  const [tournamentIds, eventIds] = [idsOf("tournament"), idsOf("event")];
  const [tournaments, events] = await Promise.all([
    tournamentIds.length ? client.tournament.findMany({ where: { id: { in: tournamentIds } }, select: { id: true } }) : Promise.resolve([]),
    eventIds.length ? client.event.findMany({ where: { id: { in: eventIds } }, select: { id: true } }) : Promise.resolve([]),
  ]);
  const existing = new Set([...tournaments.map((t) => `tournament|${t.id}`), ...events.map((e) => `event|${e.id}`)]);

  const installations: ActivityInstallation[] = installs
    .filter((i): i is typeof i & { installationId: string } => i.installationId !== null)
    .map((i) => ({
      installationId: i.installationId,
      appVersion: i.appVersion,
      os: i.os,
      firstAt: i._min.at as Date,
      lastAt: i._max.at as Date,
      rows: i._count._all,
    }))
    .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime() || a.installationId.localeCompare(b.installationId));

  const counts: ArbiterCounts = {
    installations: new Set(installations.map((i) => i.installationId)).size,
    firstAt: minDate(all._min.at, pollSpan._min.day),
    lastAt: maxDate(all._max.at, pollSpan._max.day),
    opsTotal: all._count._all,
    polls90: pollDays.reduce((n, d) => n + d.count, 0),
    ...foldCounts(groups.map((g) => ({ kind: g.kind, outcome: g.outcome, n: g._count._all }))),
  };

  return {
    account: { ...account, role: String(account.role) },
    counts,
    installations,
    polls: pollDays.map((d) => ({ day: utcDay(d.day), count: d.count })),
    timeline: {
      rows: page.map((r) => ({
        id: r.id,
        at: r.at,
        kind: r.kind,
        outcome: r.outcome,
        status: r.status,
        code: r.code,
        source: r.source,
        installationId: r.installationId,
        appVersion: r.appVersion,
        os: r.os,
        device: r.device,
        targetType: r.targetType,
        targetId: r.targetId,
        targetName: r.targetName,
        targetExists: !!r.targetId && existing.has(`${r.targetType}|${r.targetId}`),
      })),
      total,
      page: state.page,
      pageSize,
      totalPages: state.totalPages,
    },
    filters,
  };
}

// ---------------------------------------------------------------------------
// CSV

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isRealDay = (s: string) => DAY_RE.test(s) && utcDay(new Date(`${s}T00:00:00.000Z`)) === s;

/**
 * The query of `GET /api/offline/stats/activity.csv`: an optional account,
 * an optional window of whole UTC days (`from` / `to` inclusive,
 * `YYYY-MM-DD`). Missing `from`: 90 days before `to`; missing `to`: today.
 */
export const activityCsvQuerySchema = z
  .object({
    userId: z.string().trim().min(1).max(64).optional(),
    from: z.string().refine(isRealDay, "expected YYYY-MM-DD").optional(),
    to: z.string().refine(isRealDay, "expected YYYY-MM-DD").optional(),
  })
  .strict();
export type ActivityCsvQuery = z.infer<typeof activityCsvQuerySchema>;

export type CsvWindow = { from: Date; to: Date; fromDay: string; toDay: string };

/**
 * The window of a CSV request: `[from 00:00, (to + 1 day) 00:00)` UTC.
 * Refused (no silent truncation): `from` after `to`, or more than
 * `CSV_MAX_WINDOW_DAYS` days.
 */
export function csvWindow(query: Pick<ActivityCsvQuery, "from" | "to">, now: Date = new Date()): CsvWindow | { refused: "order" | "tooLong" } {
  const toDay = query.to ?? utcDay(now);
  const to = new Date(new Date(`${toDay}T00:00:00.000Z`).getTime() + DAY_MS);
  const fromDay = query.from ?? utcDay(new Date(to.getTime() - ACTIVITY_WINDOW_DAYS * DAY_MS));
  const from = new Date(`${fromDay}T00:00:00.000Z`);
  if (from >= to) return { refused: "order" };
  if ((to.getTime() - from.getTime()) / DAY_MS > CSV_MAX_WINDOW_DAYS) return { refused: "tooLong" };
  return { from, to, fromDay, toDay };
}

/**
 * A cell a spreadsheet must not read as a formula: a text starting with
 * `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`
 * (OWASP "CSV injection"). The device label and the target's name are text
 * the arbiter typed.
 */
export function csvSafeCell(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export const ACTIVITY_CSV_HEADER = [
  "at",
  "userId",
  "userEmail",
  "kind",
  "outcome",
  "status",
  "code",
  "source",
  "installationId",
  "appVersion",
  "os",
  "device",
  "targetType",
  "targetId",
  "targetName",
] as const;

/** Header + one row per stored operation of the window (oldest first), every cell neutralised. */
export async function activityCsvRows(
  client: Pick<PrismaClient, "offlineActivity">,
  opts: { userId?: string; from: Date; to: Date },
): Promise<string[][]> {
  const rows = await client.offlineActivity.findMany({
    where: { ...(opts.userId ? { userId: opts.userId } : {}), at: { gte: opts.from, lt: opts.to } },
    orderBy: [{ at: "asc" }, { id: "asc" }],
    include: { user: { select: { email: true } } },
  });
  return [
    [...ACTIVITY_CSV_HEADER],
    ...rows.map((r) =>
      [
        r.at.toISOString(),
        r.userId,
        r.user.email,
        r.kind,
        r.outcome,
        String(r.status),
        r.code,
        r.source,
        r.installationId,
        r.appVersion,
        r.os,
        r.device,
        r.targetType,
        r.targetId,
        r.targetName,
      ].map(csvSafeCell),
    ),
  ];
}
