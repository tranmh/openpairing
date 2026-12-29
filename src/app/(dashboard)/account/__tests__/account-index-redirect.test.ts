import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { runPage } from "@/test/server-page";
import AccountIndexPage from "../page";

/**
 * The /account index redirect. The page has no content of its own: it bounces
 * an unauthenticated visitor to /login with `?next=/account` (so they land
 * back here after signing in, not on the generic login target) and forwards
 * everyone else straight to /account/profile.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe("/account index page — redirects", () => {
  it("redirects unauthenticated visitors to /login with a next=/account param", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => AccountIndexPage())).toEqual({ redirect: "/login?next=/account" });
    vi.mocked(auth).mockResolvedValue({ user: {} } as never);
    expect(await runPage(() => AccountIndexPage())).toEqual({ redirect: "/login?next=/account" });
  });

  it("forwards authenticated visitors straight to /account/profile", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "PLAYER" } } as never);
    expect(await runPage(() => AccountIndexPage())).toEqual({ redirect: "/account/profile" });
  });
});
