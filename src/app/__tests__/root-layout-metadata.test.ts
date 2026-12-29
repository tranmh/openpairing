import { describe, it, expect, vi } from "vitest";
import { getTranslations } from "next-intl/server";
import { generateMetadata } from "../layout";

/**
 * The root layout's metadata: the description is locale-aware — it comes
 * from the `manifest` namespace through generateMetadata, not a hardcoded
 * German string.
 */
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("next/font/google", () => ({
  Geist: () => ({ variable: "--font-geist-sans" }),
  Geist_Mono: () => ({ variable: "--font-geist-mono" }),
}));

describe("root layout metadata", () => {
  it("description comes from the manifest translations namespace", async () => {
    const metadata = await generateMetadata();
    expect(getTranslations).toHaveBeenCalledWith("manifest");
    expect(metadata.description).toBe("manifest.description");
  });

  it("does not hardcode the German description string; it follows the locale", async () => {
    vi.mocked(getTranslations).mockImplementationOnce((async () => (key: string) =>
      key === "description" ? "Chess tournament management" : key) as never);
    const metadata = await generateMetadata();
    expect(metadata.description).toBe("Chess tournament management");
    expect(metadata.description).not.toBe("Schachturnier-Verwaltungssystem");
  });
});
