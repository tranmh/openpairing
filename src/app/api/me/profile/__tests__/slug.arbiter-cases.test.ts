/**
 * Arbiter cases: the public slug of an arbiter profile (`User.publicSlug`,
 * PATCH /api/me/profile, page /public/arbiters/[slugOrId]) follows the one
 * slug rule of tournaments and events (D5.5, src/lib/validations/slug.ts):
 * trimmed, words of a-z / 0-9 joined by single hyphens, 3-80 characters, not
 * shaped like a record id (the page resolves slug OR id); blank or null = no
 * slug; absent = left alone; a stored slug sent back unchanged keeps saving.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/auth-helpers", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: { user: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() } },
}));

import { PATCH } from "../route";
import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { profileUpdateInput, profileUpdateSchema } from "@/lib/validations/profile";

const USER = { id: "u-1", role: "ARBITER", email: "u@x", name: "U" } as const;
type Res = { status: number; body: { error?: string; details?: { message: string }[] } };

let stored: string | null = null;

beforeEach(() => {
  stored = null;
  vi.mocked(requireAuth).mockResolvedValue({ session: { user: USER } as never, user: USER as never });
  vi.mocked(db.user.findFirst).mockReset().mockResolvedValue(null);
  vi.mocked(db.user.findUnique).mockReset().mockImplementation((async () => ({ publicSlug: stored })) as never);
  vi.mocked(db.user.update).mockReset().mockImplementation((async (args: { data: Record<string, unknown> }) => ({
    id: USER.id,
    publicSlug: "publicSlug" in args.data ? args.data.publicSlug : stored,
  })) as never);
});

async function patch(body: unknown): Promise<Res> {
  return (await PATCH({ json: async () => body } as unknown as Request)) as unknown as Res;
}

function written(): Record<string, unknown> | undefined {
  const call = vi.mocked(db.user.update).mock.calls[0];
  return call ? (call[0] as { data: Record<string, unknown> }).data : undefined;
}

describe("schema: the shared slug rule", () => {
  const accepted = ["abc", "anna-schmidt", "fm-anna-2026", "2026", "a1b", "x".repeat(80), "550e8400-e29b-41d4"];
  test.each(accepted)("accepts %j", (slug) => {
    expect(profileUpdateSchema.safeParse({ publicSlug: slug }).success).toBe(true);
  });

  const refused: [string, string][] = [
    ["ab", "too short"],
    ["x".repeat(81), "too long"],
    ["Anna", "uppercase is refused, not lowercased"],
    ["anna schmidt", "inner space"],
    ["-anna", "leading hyphen"],
    ["anna-", "trailing hyphen"],
    ["anna--schmidt", "double hyphen"],
    ["anna_schmidt", "underscore"],
    ["müller", "umlaut"],
    ["clh3x9q0a0000qwerty1234ab", "id shape: c + 24 letters/digits"],
  ];
  test.each(refused)("refuses %j (%s)", (slug) => {
    expect(profileUpdateSchema.safeParse({ publicSlug: slug }).success).toBe(false);
  });

  test("spaces around the slug are trimmed", () => {
    const r = profileUpdateSchema.safeParse({ publicSlug: "  anna-schmidt \t" });
    expect(r.success && r.data.publicSlug).toBe("anna-schmidt");
  });

  test("blank, null and absent are valid", () => {
    expect(profileUpdateSchema.safeParse({ publicSlug: "   " }).success).toBe(true);
    expect(profileUpdateSchema.safeParse({ publicSlug: null }).success).toBe(true);
    expect(profileUpdateSchema.safeParse({}).success).toBe(true);
  });

  test("a 25-character slug starting with c but with a hyphen is not id-shaped", () => {
    expect(profileUpdateSchema.safeParse({ publicSlug: "chess-club-north-district" }).success).toBe(true);
  });

  test("the id-shape message is the shared one", () => {
    const r = profileUpdateSchema.safeParse({ publicSlug: "clh3x9q0a0000qwerty1234ab" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.map((i) => i.message)).toContain("This slug looks like an internal id; use words joined by hyphens");
  });
});

describe("profileUpdateInput: the stored slug sent back", () => {
  test("stored legacy slug sent back exactly: dropped from the body", () => {
    expect(profileUpdateInput({ publicSlug: "Old_Slug", bio: "x" }, "Old_Slug")).toEqual({ bio: "x" });
  });
  test("case-only change counts as a change", () => {
    expect(profileUpdateInput({ publicSlug: "old_slug" }, "Old_Slug")).toEqual({ publicSlug: "old_slug" });
  });
  test("no stored slug: body as sent", () => {
    expect(profileUpdateInput({ publicSlug: "" }, null)).toEqual({ publicSlug: "" });
  });
  test("non-object body: as sent", () => {
    expect(profileUpdateInput(null, "x")).toBe(null);
    expect(profileUpdateInput([1], "x")).toEqual([1]);
  });
});

describe("PATCH /api/me/profile as the arbiter uses it", () => {
  test("a new valid slug is written", async () => {
    const res = await patch({ publicSlug: "fa-anna-schmidt" });
    expect(res.status).toBe(200);
    expect(written()).toMatchObject({ publicSlug: "fa-anna-schmidt" });
  });

  test("a slug typed with spaces around is stored trimmed and checked trimmed for uniqueness", async () => {
    const res = await patch({ publicSlug: " anna-schmidt " });
    expect(res.status).toBe(200);
    expect(written()).toMatchObject({ publicSlug: "anna-schmidt" });
    expect(vi.mocked(db.user.findFirst).mock.calls[0][0]).toMatchObject({ where: { publicSlug: "anna-schmidt" } });
  });

  test("an id-shaped slug is refused with 400 and nothing is written", async () => {
    const res = await patch({ publicSlug: "cm1abcdefghijklmnopqrstuv" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(db.user.update).not.toHaveBeenCalled();
  });

  test("blank slug removes it (stored as null, the profile is reached by its id)", async () => {
    stored = "anna-schmidt";
    const res = await patch({ publicSlug: "  " });
    expect(res.status).toBe(200);
    expect(written()).toMatchObject({ publicSlug: null });
  });

  test("null removes it", async () => {
    stored = "anna-schmidt";
    await patch({ publicSlug: null });
    expect(written()).toMatchObject({ publicSlug: null });
  });

  test("absent slug: left alone, other fields saved", async () => {
    stored = "anna-schmidt";
    const res = await patch({ bio: "Arbiter since 2010" });
    expect(res.status).toBe(200);
    expect(written()).not.toHaveProperty("publicSlug");
    expect(written()).toMatchObject({ bio: "Arbiter since 2010" });
  });

  test("a legacy stored slug sent back unchanged keeps saving (bio changed)", async () => {
    stored = "Anna_Schmidt";
    const res = await patch({ publicSlug: "Anna_Schmidt", bio: "new bio" });
    expect(res.status).toBe(200);
    expect(written()).not.toHaveProperty("publicSlug");
    expect(written()).toMatchObject({ bio: "new bio" });
    expect(db.user.findFirst).not.toHaveBeenCalled();
  });

  test("a legacy id-shaped stored slug sent back unchanged keeps saving", async () => {
    stored = "cm1abcdefghijklmnopqrstuv";
    const res = await patch({ publicSlug: "cm1abcdefghijklmnopqrstuv", profileEnabled: true });
    expect(res.status).toBe(200);
  });

  test("a legacy slug changed to another invalid one is refused", async () => {
    stored = "Anna_Schmidt";
    const res = await patch({ publicSlug: "Anna_Schmidt2" });
    expect(res.status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  test("a legacy slug changed only in case must meet the rule", async () => {
    stored = "Anna";
    expect((await patch({ publicSlug: "ANNA" })).status).toBe(400);
  });

  test("a legacy slug changed to a valid one is written", async () => {
    stored = "Anna_Schmidt";
    const res = await patch({ publicSlug: "anna-schmidt" });
    expect(res.status).toBe(200);
    expect(written()).toMatchObject({ publicSlug: "anna-schmidt" });
  });

  test("the legacy slug sent back with spaces around is a change and must meet the rule", async () => {
    stored = "Anna_Schmidt";
    expect((await patch({ publicSlug: " Anna_Schmidt " })).status).toBe(400);
  });

  test("another user's legacy slug gives no tolerance (only the own stored slug)", async () => {
    stored = null;
    expect((await patch({ publicSlug: "Other_Legacy" })).status).toBe(400);
  });

  test("a valid slug another arbiter holds: 409 slugTaken", async () => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({ id: "other" } as never);
    const res = await patch({ publicSlug: "taken-slug" });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("slugTaken");
  });

  test("a malformed JSON body answers 400 invalidJson", async () => {
    const res = (await PATCH({ json: async () => { throw new SyntaxError("bad"); } } as unknown as Request)) as unknown as Res;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidJson");
  });
});
