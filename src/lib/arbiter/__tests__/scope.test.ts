import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/public/resolve-arbiter", () => ({
  resolveArbiter: vi.fn(),
}));

import { resolveArbiterScope } from "@/lib/arbiter/scope";
import { resolveArbiter } from "@/lib/public/resolve-arbiter";

beforeEach(() => {
  vi.mocked(resolveArbiter).mockReset();
});

describe("resolveArbiterScope", () => {
  test("returns null when the slug resolves to nothing (routes 404)", async () => {
    vi.mocked(resolveArbiter).mockResolvedValueOnce(null);
    expect(await resolveArbiterScope("unknown-slug")).toBeNull();
    expect(resolveArbiter).toHaveBeenCalledWith("unknown-slug");
  });

  test("maps a canonical resolution to a canonical scope keyed on user id", async () => {
    const resolved = {
      kind: "canonical" as const,
      user: {
        id: "u1",
        name: "Martin Müller",
        publicSlug: "muller-martin",
        arbiterTitle: null,
        arbiterFederation: null,
        bio: null,
        avatarUrl: null,
        bannerUrl: null,
        accentColor: null,
        socialLinks: null,
      },
    };
    vi.mocked(resolveArbiter).mockResolvedValueOnce(resolved);

    const result = await resolveArbiterScope("muller-martin");

    expect(result).toEqual({
      resolved,
      scope: { kind: "canonical", userId: "u1" },
    });
  });

  test("maps a stub resolution to a stub scope keyed on alias id", async () => {
    const resolved = {
      kind: "stub" as const,
      alias: {
        id: "a1",
        normalizedName: "hans-richter",
        rawNames: ["Hans Richter"],
      },
    };
    vi.mocked(resolveArbiter).mockResolvedValueOnce(resolved);

    const result = await resolveArbiterScope("hans-richter");

    expect(result).toEqual({
      resolved,
      scope: { kind: "stub", aliasId: "a1" },
    });
  });
});
