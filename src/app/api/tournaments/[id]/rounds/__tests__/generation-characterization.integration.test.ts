/**
 * Characterization of every round generator on real Postgres
 * (docs/plans/arbiter-flexibility.md, Phase 5): the rows each generator of the
 * seven types writes — rounds, pairings, team matches, boards, the
 * tournament's and the stage's columns — and its answers and audit entries,
 * pinned in the snapshot file before the generators were split into
 * `plan()` / `persist()`. The split must not change a single row.
 *
 * The Swiss engines run for real (bbpPairings in `bin/`). Placement and
 * playoff pipeline stages are pinned by the mocked stage-prelude.test.ts.
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database, src/app/api/CLAUDE.md).
 */
import "dotenv/config";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
  unstable_cache: (fn: unknown) => fn,
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: fixtureUser.id } } })),
  requireTournamentReadAccess: vi.fn(async () => ({ access: "FULL" })),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/backup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/backup")>()),
  createAutoBackup: vi.fn(async (_id: string, reason: string) => {
    events.push(`backup:${reason}`);
  }),
}));
vi.mock("@/lib/pairing/round-generation/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/round-generation/notify")>()),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
  fireRoundPublishedEmail: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async (args: { type: string; meta?: Record<string, unknown> }) => {
    events.push(`audit:${args.type}:${JSON.stringify(args.meta ?? {})}`);
  }),
  userActor: vi.fn(() => ({ kind: "USER", userId: fixtureUser.id })),
}));

import { db } from "@/lib/db";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import {
  GENERATION_SCENARIOS,
  cleanupFixtures,
  normalizedState,
  playOpenRounds,
  type FixtureContext,
} from "./helpers/generation-fixtures";

const fixtureUser = { id: "" };
const events: string[] = [];
const haveDb = Boolean(process.env.DATABASE_URL);
// Each scenario runs several generations, the Swiss ones through the real engine
// binary: well past the 5 s default on a loaded machine (CI, a parallel e2e run).
vi.setConfig({ testTimeout: 60_000 });
const haveBbp = existsSync(join(process.cwd(), "bin", "bbpPairings"));
const f: FixtureContext = { db, userId: "", run: `zz-gen-char-${Date.now()}`, tournamentIds: [] };

/** A response body without ids (they differ per run). */
function stripIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripIds);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "id" || k.endsWith("Id") || k === "createdAt" || k === "updatedAt") continue;
      out[k] = stripIds(v);
    }
    return out;
  }
  return value;
}

async function generate(tournamentId: string, query: string) {
  const res = (await generateRoundRoute(
    new Request(`http://localhost/api/tournaments/${tournamentId}/rounds${query ? `?${query}` : ""}`, { method: "POST" }),
    { params: Promise.resolve({ id: tournamentId }) },
  )) as unknown as { status: number; body: unknown };
  const body = res.body as Record<string, unknown> | null;
  return {
    status: res.status,
    code: (body && !Array.isArray(body) && (body.code as string)) || null,
    blockCode: (body && !Array.isArray(body) && (body.block as { code?: string } | undefined)?.code) || null,
    body: res.status < 300 ? stripIds(body) : null,
  };
}

describe.skipIf(!haveDb)("round generation characterization (real DB)", () => {
  beforeAll(async () => {
    const user = await db.user.create({ data: { email: `${f.run}@example.invalid`, name: f.run } });
    fixtureUser.id = user.id;
    f.userId = user.id;
  });

  afterAll(async () => {
    await cleanupFixtures(f);
    if (fixtureUser.id) await db.user.delete({ where: { id: fixtureUser.id } });
    await db.$disconnect();
  });

  for (const scenario of GENERATION_SCENARIOS) test.skipIf(scenario.name.startsWith("SWISS") && !haveBbp)(scenario.name, async () => {
    events.length = 0;
    const tournamentId = await scenario.setup(f);
    const answers = [];
    const states = [];
    for (const step of scenario.steps) {
      if ("generate" in step) {
        answers.push(await generate(tournamentId, step.generate));
        states.push(await normalizedState(f, tournamentId));
      } else {
        await playOpenRounds(f, tournamentId, step.play);
      }
    }
    expect({ answers, events: [...events], states }).toMatchSnapshot();
  });
});
