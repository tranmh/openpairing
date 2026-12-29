import { beforeEach, describe, expect, test, vi } from "vitest";

/**
 * D5.5: stored slugs are never rewritten, so a slug stored before the slug
 * rule (or breaking it) must still open its public event: the public API
 * route and the hub page's resolver look the segment up verbatim, by
 * publicSlug or id, without validating or normalising it.
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

type Row = { id: string; publicSlug: string; name: string; tournaments: unknown[] };
const rows: Row[] = [
  { id: "cmevent00000000000000000a", publicSlug: "old-open-", name: "Legacy trailing", tournaments: [] },
  { id: "cmevent00000000000000000b", publicSlug: "a--b", name: "Legacy double", tournaments: [] },
  { id: "cmevent00000000000000000c", publicSlug: "Alt-Turnier", name: "Legacy uppercase", tournaments: [] },
  { id: "cmevent00000000000000000d", publicSlug: "festival-2026", name: "Valid", tournaments: [] },
];

vi.mock("@/lib/db", () => ({
  db: {
    event: {
      findFirst: vi.fn(async ({ where }: { where: { OR: Array<{ publicSlug?: string; id?: string }> } }) => {
        const [bySlug, byId] = where.OR;
        return rows.find((r) => r.publicSlug === bySlug.publicSlug || r.id === byId.id) ?? null;
      }),
    },
    player: { count: vi.fn(async () => 0), findMany: vi.fn(async () => []) },
  },
}));

import { GET } from "../route";
import { resolvePublicEvent } from "@/lib/public/resolve-event";

async function get(slug: string) {
  const res = (await GET(new Request(`http://localhost/api/public/events/${slug}`), {
    params: Promise.resolve({ slug }),
  })) as Response;
  return { status: res.status, body: (await res.json()) as { name?: string } };
}

beforeEach(() => vi.clearAllMocks());

describe("GET /api/public/events/[slug]", () => {
  test.each(rows.map((r) => [r.publicSlug, r.name]))("stored slug %j resolves → %s", async (slug, name) => {
    const r = await get(slug);
    expect(r.status).toBe(200);
    expect(r.body.name).toBe(name);
  });
  test.each(rows.map((r) => [r.id, r.name]))("id %j resolves → %s", async (id, name) => {
    expect((await get(id)).body.name).toBe(name);
  });
  test.each(["old-open", "alt-turnier", "a-b", "Festival-2026"])(
    "no normalisation: %j (a near miss) → 404",
    async (slug) => {
      expect((await get(slug)).status).toBe(404);
    },
  );
});

describe("resolvePublicEvent (the hub page /public/events/[eventSlug])", () => {
  test.each(rows.map((r) => [r.publicSlug, r.name]))("stored slug %j resolves → %s", async (slug, name) => {
    expect((await resolvePublicEvent(slug)).name).toBe(name);
  });
  test("a near miss → notFound()", async () => {
    await expect(resolvePublicEvent("old-open")).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  });
});
