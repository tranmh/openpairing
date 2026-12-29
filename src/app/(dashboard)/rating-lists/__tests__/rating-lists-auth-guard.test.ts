import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { RatingListTabs } from "@/components/rating-list/rating-list-tabs";
import { findElement, rendered, runPage } from "@/test/server-page";
import RatingListsPage from "../page";

/** The /rating-lists page: login gate, and the session role handed to the tabs. */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe("/rating-lists page — auth guard", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => RatingListsPage())).toEqual({ redirect: "/login" });
  });

  it("passes the session role through to RatingListTabs, defaulting to PLAYER when absent", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ADMIN" } } as never);
    expect(findElement(rendered(await runPage(() => RatingListsPage())), RatingListTabs).props.userRole).toBe(
      "ADMIN",
    );
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1" } } as never);
    expect(findElement(rendered(await runPage(() => RatingListsPage())), RatingListTabs).props.userRole).toBe(
      "PLAYER",
    );
  });
});
