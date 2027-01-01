import { describe, it, expect, vi } from "vitest";
import { getTranslations } from "next-intl/server";
import { generateMetadata } from "../layout";

/**
 * The root layout's metadata: the description is locale-aware — it comes
 * from the `landing` namespace through generateMetadata, not a hardcoded
 * German string.
 */
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("next/font/google", () => ({
  Geist: () => ({ variable: "--font-geist-sans" }),
  Geist_Mono: () => ({ variable: "--font-geist-mono" }),
}));

describe("root layout metadata", () => {
  it("the description is the home page's own sentence, translated", async () => {
    const metadata = await generateMetadata();
    expect(getTranslations).toHaveBeenCalledWith("landing");
    expect(metadata.description).toBe("landing.intro");
  });

  it("every page has a preview image and the site's name", async () => {
    const { openGraph } = await generateMetadata();
    expect(openGraph).toMatchObject({ siteName: "OpenPairing", images: [{ url: "/og-image.png", width: 1200, height: 630 }] });
  });

  it("follows the locale", async () => {
    vi.mocked(getTranslations).mockImplementationOnce((async () => (key: string) =>
      key === "intro" ? "Chess tournament management" : key) as never);
    const metadata = await generateMetadata();
    expect(metadata.description).toBe("Chess tournament management");
  });
});
