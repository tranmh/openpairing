import { beforeEach, describe, expect, test, vi } from "vitest";

/**
 * Decision D5.5 through the event routes (POST /api/events, PUT
 * /api/events/[id]): a new or changed slug meets the shared slug rule
 * (src/lib/validations/slug.ts), a stored one sent back unchanged keeps
 * saving, a blank one is generated (create) or kept (edit), a slug another
 * event holds answers 409. Driven against a small in-memory event table.
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  requireEventAccess: vi.fn(),
  canManageTournaments: () => true,
  isAdminTier: () => false,
}));

type Row = { id: string; publicSlug: string; [k: string]: unknown };
const table: Row[] = [];

vi.mock("@/lib/db", () => ({
  db: {
    event: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; publicSlug?: string } }) => {
        const row = table.find((r) => (where.id ? r.id === where.id : r.publicSlug === where.publicSlug));
        return row ? { ...row } : null;
      }),
      create: vi.fn(async ({ data }: { data: Row }) => {
        if (table.some((r) => r.publicSlug === data.publicSlug)) throw Object.assign(new Error("dup"), { code: "P2002" });
        const row = { ...data, id: `e${table.length + 1}` };
        table.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Row }) => {
        if (table.some((r) => r.id !== where.id && r.publicSlug === data.publicSlug))
          throw Object.assign(new Error("dup"), { code: "P2002" });
        const row = table.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return { ...row };
      }),
    },
    // No tournament lookup: an event may share a slug with a tournament.
    tournament: {
      findUnique: vi.fn(async () => {
        throw new Error("the event routes must not look at tournament slugs");
      }),
    },
  },
}));

import { requireAuth, requireEventAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { POST } from "../route";
import { PUT } from "../[id]/route";

const req = (method: string, body: unknown) =>
  new Request("http://localhost/api/events", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

async function post(body: Record<string, unknown>) {
  const res = (await POST(req("POST", body), { params: Promise.resolve({}) } as never)) as Response;
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
async function put(id: string, body: Record<string, unknown>) {
  const res = (await PUT(req("PUT", body), { params: Promise.resolve({ id }) })) as Response;
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/** The full form as the edit page sends it, from a stored row. */
const formOf = (row: Row) => ({
  name: row.name as string,
  publicSlug: row.publicSlug,
  description: "",
  location: (row.location as string) ?? "",
  dateFrom: "",
  dateTo: "",
  organizer: "",
  website: "",
  email: "",
  heroImageUrl: "",
});

function seed(rows: Row[]) {
  table.length = 0;
  table.push(...rows.map((r) => ({ ...r })));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ session: {}, user: { id: "u1", role: "ARBITER" } } as never);
  vi.mocked(requireEventAccess).mockResolvedValue({ session: {}, event: { id: "e1", createdById: "u1" }, permission: "OWNER" } as never);
  seed([
    { id: "e1", name: "Festival", publicSlug: "festival-2026" },
    { id: "legacy", name: "Old", publicSlug: "old-open-" },
    { id: "legacy2", name: "Old 2", publicSlug: "Alt--Turnier" },
  ]);
});

const VALID = ["open", "open-2026", "stuttgart-open-2026", "2026", "550e8400-e29b-41d4-a716-446655440000", "a".repeat(80), "map"];
const INVALID: Array<[string, string]> = [
  ["Open-2026", "uppercase"],
  ["open 2026", "space inside"],
  ["open--2026", "double hyphen"],
  ["-open", "leading hyphen"],
  ["open-", "trailing hyphen"],
  ["groß-gerau", "ß"],
  ["münchen", "umlaut"],
  ["москва", "Cyrillic"],
  ["open-🏆", "emoji"],
  ["a".repeat(81), "81 characters"],
  ["ab", "2 characters"],
  ["cmabc123def456ghi789jkl0m", "id-shaped"],
];

describe("POST /api/events (create)", () => {
  test.each(VALID)("valid %j → 201, written as typed", async (slug) => {
    const r = await post({ name: "Neu", publicSlug: slug });
    expect(r.status).toBe(201);
    expect(r.body.publicSlug).toBe(slug);
  });
  test.each(INVALID)("%j (%s) → 400, nothing written", async (slug) => {
    const r = await post({ name: "Neu", publicSlug: slug });
    expect(r.status).toBe(400);
    expect(db.event.create).not.toHaveBeenCalled();
  });
  test.each(["", "   ", "\t"])("blank %j → generated from the name (transliterated)", async (slug) => {
    const r = await post({ name: "Groß Ölbronn Open", publicSlug: slug });
    expect(r.status).toBe(201);
    expect(r.body.publicSlug).toMatch(/^gross-oelbronn-open-[a-z0-9]+$/);
  });
  test("absent → generated", async () => {
    const r = await post({ name: "Festival" });
    expect(r.status).toBe(201);
    expect(r.body.publicSlug).toMatch(/^festival-[a-z0-9]+$/);
  });
  test("spaces around a valid slug → trimmed", async () => {
    const r = await post({ name: "Neu", publicSlug: "  open-2026 " });
    expect(r.status).toBe(201);
    expect(r.body.publicSlug).toBe("open-2026");
  });
  test("a slug another event holds → 409 slugAlreadyInUse on the field", async () => {
    const r = await post({ name: "Neu", publicSlug: "festival-2026" });
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: "slugAlreadyInUse", details: { field: "publicSlug" } });
  });
  test("an event slug equal to a tournament's slug → allowed (other URL: /public/events/…)", async () => {
    const r = await post({ name: "Neu", publicSlug: "stuttgart-open" });
    expect(r.status).toBe(201);
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });
  test("a stored legacy slug typed for a NEW event → refused by the rule (no stored value to keep)", async () => {
    const r = await post({ name: "Neu", publicSlug: "old-open-" });
    expect(r.status).toBe(400);
  });
});

describe("PUT /api/events/[id] (edit)", () => {
  test.each(VALID)("changed to valid %j → 200", async (slug) => {
    const r = await put("e1", { ...formOf(table[0]), publicSlug: slug });
    expect(r.status).toBe(200);
    expect(table[0].publicSlug).toBe(slug);
  });
  test.each(INVALID)("changed to %j (%s) → 400, slug unchanged", async (slug) => {
    const r = await put("e1", { ...formOf(table[0]), publicSlug: slug });
    expect(r.status).toBe(400);
    expect(table[0].publicSlug).toBe("festival-2026");
  });
  test.each([
    ["legacy", "old-open-"],
    ["legacy2", "Alt--Turnier"],
  ])("legacy %s %j sent back unchanged + location changed → 200, slug kept", async (id, slug) => {
    const row = table.find((r) => r.id === id)!;
    const r = await put(id, { ...formOf(row), location: "Stuttgart" });
    expect(r.status).toBe(200);
    expect(row.publicSlug).toBe(slug);
    expect(row.location).toBe("Stuttgart");
  });
  test.each(["old-open--", "-old-open-", "Old-Open-", "old open-"])(
    "legacy 'old-open-' changed to another invalid %j → 400, slug kept",
    async (slug) => {
      const row = table[1];
      const r = await put("legacy", { ...formOf(row), publicSlug: slug });
      expect(r.status).toBe(400);
      expect(row.publicSlug).toBe("old-open-");
    },
  );
  test("legacy changed to a valid slug → 200 (it may move once the arbiter wants it to)", async () => {
    const r = await put("legacy", { ...formOf(table[1]), publicSlug: "old-open" });
    expect(r.status).toBe(200);
    expect(table[1].publicSlug).toBe("old-open");
  });
  test("case-only change of a legacy uppercase slug to lowercase → 200", async () => {
    const r = await put("legacy2", { ...formOf(table[2]), publicSlug: "alt-turnier" });
    expect(r.status).toBe(200);
    expect(table[2].publicSlug).toBe("alt-turnier");
  });
  test("case-only change of a valid slug to uppercase → 400", async () => {
    const r = await put("e1", { ...formOf(table[0]), publicSlug: "Festival-2026" });
    expect(r.status).toBe(400);
  });
  test.each(["", "  "])("blank %j → the stored slug is kept (public URL does not move)", async (slug) => {
    const r = await put("legacy", { ...formOf(table[1]), publicSlug: slug, name: "Renamed" });
    expect(r.status).toBe(200);
    expect(table[1].publicSlug).toBe("old-open-");
    expect(table[1].name).toBe("Renamed");
  });
  test("slug absent from the body → kept", async () => {
    const { publicSlug: _omit, ...rest } = formOf(table[0]);
    const r = await put("e1", rest);
    expect(r.status).toBe(200);
    expect(table[0].publicSlug).toBe("festival-2026");
  });
  test("changed to another event's slug → 409 on the field", async () => {
    const r = await put("e1", { ...formOf(table[0]), publicSlug: "old-open-" });
    // "old-open-" breaks the rule (it is not e1's stored slug): 400 before the probe
    expect(r.status).toBe(400);
    seed([...table, { id: "e9", name: "X", publicSlug: "taken-slug" }]);
    const r2 = await put("e1", { ...formOf(table[0]), publicSlug: "taken-slug" });
    expect(r2.status).toBe(409);
    expect(r2.body).toEqual({ error: "slugAlreadyInUse", details: { field: "publicSlug" } });
  });
  test("one event's legacy slug sent to another event → 400 (only the own stored slug is kept)", async () => {
    const r = await put("legacy2", { ...formOf(table[2]), publicSlug: "old-open-" });
    expect(r.status).toBe(400);
  });
});
