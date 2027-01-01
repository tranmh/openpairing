/**
 * "Remove demo data" deletes each demo tournament with the statements of
 * DELETE /api/tournaments/[id] (src/lib/rounds/tournament-wide.ts, the global
 * lock order of src/lib/CLAUDE.md): both run against one recorder and must
 * write the same transaction log — started and not started, and the re-run
 * when a round appeared while the delete waited. The route itself is pinned
 * by its own test (`delete-lock-order.test.ts`).
 */
vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
  requireOwnerPermission: vi.fn(async () => null),
  assertEventAttachable: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
const images = vi.hoisted(() => ({ deleteAllTournamentImages: vi.fn(async (_id: string) => undefined) }));
vi.mock("@/lib/images/service", () => images);
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => "b1") }));

const log: string[] = [];
let lockCount = 0;
let setCount = 0;
let started = true;
let roundLocks: (n: number) => string[] = () => ["r1"];
let roundSets: (n: number) => string[] = () => ["r1"];

function recorder(prefix: string) {
  return new Proxy(
    {},
    {
      get(_t, model) {
        if (model === "$queryRaw") {
          return async (strings: TemplateStringsArray, ...values: unknown[]) => {
            const sql = strings.join("?").replace(/\s+/g, " ").trim();
            log.push(`${prefix}$queryRaw ${sql} ${JSON.stringify(values)}`);
            if (/FROM "Round" WHERE "tournamentId" = \? ORDER BY "roundNumber" FOR UPDATE/.test(sql))
              return roundLocks(++lockCount).map((id) => ({ id }));
            if (sql === 'SELECT "id" FROM "Round" WHERE "tournamentId" = ?') return roundSets(++setCount).map((id) => ({ id }));
            if (sql.includes(`"status" <> 'PENDING'`)) return started ? [{ id: "r1" }] : [];
            return [];
          };
        }
        return new Proxy(
          {},
          {
            get(_m, method) {
              return async (args: unknown) => {
                const entry = `${prefix}${String(model)}.${String(method)} ${JSON.stringify(args)}`;
                log.push(entry);
                if (entry.startsWith("db.tournamentFollowUp.findMany")) return [];
                if (entry.startsWith("db.tournament.findUnique")) return { publicSlug: "slug" };
                if (entry.startsWith("tx.tournament.deleteMany")) return { count: 1 };
                if (entry.startsWith("tx.round.deleteMany")) return { count: 1 };
                return undefined;
              };
            },
          },
        );
      },
    },
  );
}

vi.mock("@/lib/db", () => ({
  get db() {
    const base = recorder("db.") as Record<string, unknown>;
    return new Proxy(base, {
      get(target, prop) {
        if (prop === "$transaction") {
          return async (cb: (tx: unknown) => unknown) => {
            log.push("BEGIN");
            return cb(recorder("tx."));
          };
        }
        return Reflect.get(target, prop);
      },
    });
  },
}));

function reset(scenario: "started" | "not-started" | "rerun") {
  log.length = 0;
  lockCount = 0;
  setCount = 0;
  started = scenario !== "not-started";
  roundLocks = scenario === "not-started" ? () => [] : scenario === "rerun" ? (n) => (n === 1 ? ["r1"] : ["r1", "r2"]) : () => ["r1"];
  roundSets = scenario === "not-started" ? () => [] : scenario === "rerun" ? () => ["r1", "r2"] : () => ["r1"];
  images.deleteAllTournamentImages.mockClear();
}
const txLog = () => log.filter((e) => !e.startsWith("db."));

describe("demo-data removal: the tournament DELETE's statements", () => {
  it.each(["started", "not-started", "rerun"] as const)("%s: same transaction log as the route, images swept", async (scenario) => {
    reset(scenario);
    const { DELETE } = await import("@/app/api/tournaments/[id]/route");
    const res = (await DELETE(new Request("http://localhost/api/tournaments/t1?confirmSlug=slug", { method: "DELETE" }), {
      params: Promise.resolve({ id: "t1" }),
    })) as unknown as { status: number };
    expect(res.status).toBe(200);
    const viaRoute = txLog();
    expect(images.deleteAllTournamentImages).toHaveBeenCalledWith("t1");

    reset(scenario);
    const { deleteTournamentAsTheRouteDoes } = await import("../remove");
    await expect(deleteTournamentAsTheRouteDoes("t1")).resolves.toBe(true);
    expect(txLog()).toEqual(viaRoute);
    expect(viaRoute.at(-1)).toBe('tx.tournament.deleteMany {"where":{"id":"t1"}}');
    expect(images.deleteAllTournamentImages).toHaveBeenCalledWith("t1");
  });
});
