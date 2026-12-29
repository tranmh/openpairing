import { describe, it, expect, vi } from "vitest";

// Navbar transitively imports @/lib/auth (NextAuth setup) — stub it out the
// same way help/__tests__/locale-dispatch.test.tsx does; we only need the
// element tree, never a real render.
vi.mock("@/components/nav/navbar", () => ({
  Navbar: () => null,
}));

import RegisterLayout, { generateMetadata } from "../layout";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { Navbar } from "@/components/nav/navbar";

describe("/register layout metadata", () => {
  it("builds the title from the pageTitle.signUp translation via buildPageTitle", async () => {
    // src/test/setup-intl.ts mocks getTranslations to resolve to a function
    // returning "<namespace>.<key>".
    const meta = await generateMetadata();
    expect(meta.title).toBe(buildPageTitle({ page: "pageTitle.signUp" }));
    expect(meta.title).toBe("pageTitle.signUp");
  });
});

describe("/register layout shell", () => {
  it("renders the public Navbar before the page content", () => {
    const el = RegisterLayout({ children: "PAGE_CONTENT_MARKER" as never });
    const children = (el as { props: { children: unknown[] } }).props.children;
    expect(Array.isArray(children)).toBe(true);
    const [navbar, page] = children as [
      { type: unknown; props: { variant: string } },
      unknown,
    ];
    expect(navbar.type).toBe(Navbar);
    expect(navbar.props.variant).toBe("public");
    expect(page).toBe("PAGE_CONTENT_MARKER");
  });
});
