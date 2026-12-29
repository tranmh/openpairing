import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { rendered, runPage } from "@/test/server-page";
import MePage from "../page";

/**
 * /me with several player identities (a parent with two children): every
 * player card links to /account/profile ("manage or split"), and the bottom
 * "Manage profiles" link stays as the umbrella entry.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));

const row = (id: string, name: string, fideId: string) => ({
  id,
  name,
  fideId,
  pkz: null,
  dwzIndex: null,
  nationalId: null,
  email: null,
  birthDate: null,
  active: true,
  tournamentId: `t-${id}`,
  tournament: {
    id: `t-${id}`,
    name: `Cup ${id}`,
    publicSlug: null,
    status: "IN_PROGRESS",
    dateFrom: null,
    eventId: null,
  },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", name: "Parent", role: "PLAYER" } } as never);
  vi.mocked(db.player.findMany).mockResolvedValue([
    row("p1", "Mia", "1001"),
    row("p2", "Max", "1002"),
  ] as never);
});

/** The `/account/profile` links of the rendered page, by their text. */
async function profileLinks(): Promise<string[]> {
  const html = renderToStaticMarkup(rendered(await runPage(() => MePage())) as ReactElement);
  return [...html.matchAll(/<a [^>]*href="\/account\/profile"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);
}

describe("/me PlayerCard multi-profile affordance", () => {
  it("renders a /account/profile entry point per card in the multi-card view", async () => {
    const links = await profileLinks();
    expect(links.filter((text) => text === "me.manageOrSplit")).toHaveLength(2);
  });

  it("still keeps the 'Manage profiles' link as the umbrella entry", async () => {
    expect((await profileLinks()).filter((text) => text === "me.manageProfiles")).toHaveLength(1);
  });
});
