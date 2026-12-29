import { describe, it, expect, vi } from "vitest";
import { getTranslations } from "next-intl/server";
import { renderToStaticMarkup } from "react-dom/server";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import { SHIPPED_BADGE_TYPES } from "@/lib/badges/catalog";
import { BadgesWall, type WallBadge } from "../badges-wall";

/**
 * The achievements of a claimed profile (docs/plans/player-journey-bundle.md,
 * D2): translated title + description instead of the raw enum, the
 * tournament of a per-tournament badge linked. The global next-intl mock
 * renders "badges.<TYPE>.<key>".
 */
async function render(badges: WallBadge[], tournaments = [{ tournamentId: "t1", tournamentName: "Spring Open" }]) {
  const el = await BadgesWall({ badges, tournaments });
  return el ? renderToStaticMarkup(el) : "";
}

describe("BadgesWall", () => {
  it("shows the translated title, the description as its hint, and links the tournament", async () => {
    const html = await render([{ id: "b1", type: "PERFECT_SCORE", payload: { tournamentId: "t1" } }]);
    expect(html).toContain("badges.PERFECT_SCORE.title");
    expect(html).toContain('title="badges.PERFECT_SCORE.description"');
    expect(html).toContain('href="/public/tournaments/t1"');
    expect(html).toContain("Spring Open");
    expect(html).not.toContain(">PERFECT_SCORE<");
  });

  it("a cumulative badge has no tournament link", async () => {
    const html = await render([{ id: "b2", type: "IRON_PLAYER_10", payload: {} }]);
    expect(html).toContain("badges.IRON_PLAYER_10.title");
    expect(html).not.toContain("href=");
  });

  it("a tournament the profile does not show (consent, hidden) is not named or linked", async () => {
    const html = await render([{ id: "b3", type: "NO_FORFEITS", payload: { tournamentId: "hidden" } }]);
    expect(html).toContain("badges.NO_FORFEITS.title");
    expect(html).not.toContain("hidden");
  });

  it("escapes the tournament name", async () => {
    const html = await render(
      [{ id: "b4", type: "PERFECT_SCORE", payload: { tournamentId: "t1" } }],
      [{ tournamentId: "t1", tournamentName: "<img src=x onerror=alert(1)>" }],
    );
    expect(html).not.toContain("<img");
  });

  it("lists shipped types only, in catalogue order; nothing at all without one", async () => {
    const html = await render([
      { id: "b5", type: "CENTURION", payload: {} },
      { id: "b6", type: "GIANT_SLAYER", payload: { tournamentId: "t1" } },
      { id: "b7", type: "PERFECT_SCORE", payload: { tournamentId: "t1" } },
    ]);
    expect(html).not.toContain("GIANT_SLAYER");
    expect(html.indexOf("PERFECT_SCORE")).toBeLessThan(html.indexOf("CENTURION"));
    expect(await render([{ id: "b8", type: "STREAK", payload: {} }])).toBe("");
    expect(await render([])).toBe("");
  });
});

describe("badge messages", () => {
  it.each([["de", de], ["en", en]] as const)("%s has a title and a description per shipped type", (_l, bundle) => {
    const badges = (bundle as unknown as { badges: Record<string, { title: string; description: string }> }).badges;
    for (const type of SHIPPED_BADGE_TYPES) {
      expect(badges?.[type]?.title, type).toBeTruthy();
      expect(badges?.[type]?.description, type).toBeTruthy();
    }
  });

  it("the description takes its number from the catalogue ({ count })", async () => {
    const calls: Array<[string, unknown]> = [];
    vi.mocked(getTranslations).mockImplementationOnce((async () => (key: string, values?: unknown) => {
      calls.push([key, values]);
      return key;
    }) as never);
    await render([{ id: "b9", type: "NO_FORFEITS", payload: {} }]);
    expect(calls).toContainEqual(["NO_FORFEITS.description", { count: 5 }]);
  });
});
