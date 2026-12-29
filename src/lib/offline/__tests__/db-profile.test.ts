/**
 * The offline profile must not touch the online one: without
 * OPENPAIRING_PROFILE, `@/lib/db` builds the same PrismaPg client as before,
 * never wraps it and never loads PGlite or its adapter
 * (docs/plans/offline-single-binary.md, isolation rule 3).
 */
const loaded = vi.hoisted(() => ({ pglite: 0, offline: 0, adapter: 0, prismaPgArgs: [] as unknown[] }));

vi.mock("@electric-sql/pglite", () => {
  loaded.pglite++;
  throw new Error("@electric-sql/pglite must not be loaded without the offline profile");
});
vi.mock("pglite-prisma-adapter", () => {
  loaded.adapter++;
  throw new Error("pglite-prisma-adapter must not be loaded without the offline profile");
});
vi.mock("@/lib/offline/prisma-adapter", () => {
  loaded.offline++;
  return { connectOfflineAdapter: vi.fn() };
});
vi.mock("@prisma/adapter-pg", () => ({
  PrismaPg: class {
    readonly provider = "postgres";
    readonly adapterName = "@prisma/adapter-pg";
    constructor(options: unknown) {
      loaded.prismaPgArgs.push(options);
    }
    connect() {
      throw new Error("no connection in this test");
    }
  },
}));
const clientOptions = vi.hoisted(() => [] as Array<{ adapter: { adapterName: string } }>);
const instances = vi.hoisted(() => [] as object[]);
vi.mock("@/generated/prisma/client", () => ({
  PrismaClient: class {
    constructor(options: { adapter: { adapterName: string } }) {
      clientOptions.push(options);
      instances.push(this);
    }
  },
}));

const g = globalThis as unknown as { prisma?: unknown };

beforeEach(() => {
  vi.resetModules();
  delete g.prisma;
  loaded.pglite = loaded.offline = loaded.adapter = 0;
  loaded.prismaPgArgs.length = 0;
  clientOptions.length = 0;
  instances.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete g.prisma;
});

describe("@/lib/db profile seam", () => {
  it("without the profile: one PrismaPg client on DATABASE_URL, unwrapped, no PGlite, no offline adapter", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    vi.stubEnv("DATABASE_URL", "postgresql://u:p@localhost:5432/x");
    const { db } = await import("@/lib/db");
    expect(loaded.prismaPgArgs).toEqual([{ connectionString: "postgresql://u:p@localhost:5432/x" }]);
    expect(clientOptions).toHaveLength(1);
    expect(clientOptions[0].adapter.adapterName).toBe("@prisma/adapter-pg");
    // The very instance PrismaClient built — no proxy in between.
    expect(db).toBe(instances[0]);
    expect(loaded).toMatchObject({ pglite: 0, offline: 0, adapter: 0 });
  });

  it("an OPENPAIRING_PROFILE other than 'offline' is the hosted profile", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "Offline ");
    vi.stubEnv("DATABASE_URL", "postgresql://u:p@localhost:5432/x");
    const { db } = await import("@/lib/db");
    expect(clientOptions[0].adapter.adapterName).toBe("@prisma/adapter-pg");
    expect(db).toBe(instances[0]);
  });

  it("with the offline profile: no PrismaPg, a wrapped client, the adapter module loaded only on connect", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    const { db } = await import("@/lib/db");
    expect(loaded.prismaPgArgs).toEqual([]);
    expect(clientOptions[0].adapter.adapterName).toBe("@electric-sql/pglite");
    expect(db).not.toBe(instances[0]);
    expect(loaded.offline).toBe(0);
    await (clientOptions[0].adapter as unknown as { connect(): Promise<unknown> }).connect();
    expect(loaded.offline).toBe(1);
  });
});
