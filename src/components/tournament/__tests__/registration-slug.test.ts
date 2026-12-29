import { describe, it, expect } from "vitest";
import { generateSlugForRegistration } from "../registration-slug";

describe("generateSlugForRegistration", () => {
  it("generates a slug from tournament name when publicSlug is empty", () => {
    const result = generateSlugForRegistration("", "Spring Open 2026");
    expect(result.shouldAutoSet).toBe(true);
    expect(result.slug).toBe("spring-open-2026");
  });

  it("generates a slug when publicSlug is undefined", () => {
    const result = generateSlugForRegistration(undefined, "City Championship");
    expect(result.shouldAutoSet).toBe(true);
    expect(result.slug).toBe("city-championship");
  });

  it("does not overwrite an existing publicSlug", () => {
    const result = generateSlugForRegistration("my-custom-slug", "Spring Open 2026");
    expect(result.shouldAutoSet).toBe(false);
    expect(result.slug).toBeNull();
  });

  it("spells umlauts and ß out, as every new slug does (decision D5/8)", () => {
    const result = generateSlugForRegistration("", "Königsturnier München");
    expect(result.shouldAutoSet).toBe(true);
    expect(result.slug).toBe("koenigsturnier-muenchen");
    expect(generateSlugForRegistration("", "Groß-Gerau Open").slug).toBe("gross-gerau-open");
  });

  it("stays within 80 characters and never ends in a hyphen", () => {
    const slug = generateSlugForRegistration("", `${"a".repeat(79)} b`).slug;
    expect(slug).toBe("a".repeat(79));
  });

  it("returns null slug when name is too short to produce a valid slug", () => {
    const result = generateSlugForRegistration("", "ab");
    expect(result.shouldAutoSet).toBe(true);
    expect(result.slug).toBeNull();
  });

  it("returns null slug when name is empty", () => {
    const result = generateSlugForRegistration("", "");
    expect(result.shouldAutoSet).toBe(true);
    expect(result.slug).toBeNull();
  });

  it("strips leading and trailing hyphens", () => {
    const result = generateSlugForRegistration("", "---Hello World---");
    expect(result.slug).toBe("hello-world");
  });

  it("collapses multiple special characters into a single hyphen", () => {
    const result = generateSlugForRegistration("", "Open   &  Rapid!!!");
    expect(result.slug).toBe("open-rapid");
  });
});
