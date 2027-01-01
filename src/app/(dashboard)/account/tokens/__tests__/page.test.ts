import { describe, it, expect, vi, beforeEach } from "vitest";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { listApiTokensForUser } from "@/lib/api-token/manage";
import { MAX_ACTIVE_TOKENS_PER_USER } from "@/lib/api-token/constants";
import { ApiTokensManager } from "@/components/account/api-tokens-manager";
import SettingsPage from "../../settings/page";
import { findElement, findElements, rendered, runPage } from "@/test/server-page";
import AccountTokensPage, { generateMetadata } from "../page";
import AccountProfilePage from "../../profile/page";

/** The /account/tokens page and its two entry points (profile page, user menu). */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/api-token/manage", () => ({ listApiTokensForUser: vi.fn() }));
vi.mock("@/app/(dashboard)/actions/sign-out", () => ({ signOutAction: vi.fn() }));

const tokenRow = {
  id: "tok1",
  userId: "u1",
  name: "CI",
  prefix: "op_abc",
  tokenHash: "never-shown",
  scopes: ["read"],
  createdAt: new Date("2026-01-01T00:00:00Z"),
  lastUsedAt: null,
  expiresAt: null,
  revokedAt: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
  vi.mocked(listApiTokensForUser).mockResolvedValue([tokenRow] as never);
  vi.mocked(db.user.findUnique).mockResolvedValue({ name: "Ann", publicSlug: null } as never);
});

describe("/account/tokens page", () => {
  it("redirects unauthenticated visitors to /login with next=/account/tokens", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => AccountTokensPage())).toEqual({
      redirect: "/login?next=/account/tokens",
    });
    expect(listApiTokensForUser).not.toHaveBeenCalled();
  });

  it("titles the page with pageTitle.apiTokens", async () => {
    expect((await generateMetadata()).title).toContain("pageTitle.apiTokens");
  });

  it("loads only the signed-in user's tokens and serializes them (no tokenHash)", async () => {
    const page = rendered(await runPage(() => AccountTokensPage()));
    expect(listApiTokensForUser).toHaveBeenCalledWith("u1");
    const tokens = findElement(page, ApiTokensManager).props.initialTokens;
    expect(tokens).toEqual([expect.objectContaining({ id: "tok1", name: "CI" })]);
    expect(JSON.stringify(tokens)).not.toContain("never-shown");
    expect(tokens[0]).not.toHaveProperty("tokenHash");
  });

  it("renders the manager with the active-token cap", async () => {
    const page = rendered(await runPage(() => AccountTokensPage()));
    expect(findElement(page, ApiTokensManager).props.maxActive).toBe(MAX_ACTIVE_TOKENS_PER_USER);
  });
});

describe("entry points", () => {
  it("the profile page links to /account/tokens", async () => {
    const page = rendered(await runPage(() => AccountProfilePage()));
    const link = findElements<{ href: string; children: unknown }>(page, Link).find(
      (l) => l.props.href === "/account/tokens",
    );
    expect(link?.props.children).toBe("apiTokens.manageLink");
  });

  it("the settings page, which the account menu opens, links to /account/tokens", async () => {
    const page = rendered(await runPage(() => SettingsPage()));
    expect(findElements<{ href: string }>(page, Link).map((l) => l.props.href)).toContain("/account/tokens");
  });
});
