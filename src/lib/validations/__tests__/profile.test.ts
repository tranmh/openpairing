import { describe, test, expect } from "vitest";
import {
  profileUpdateSchema,
  aliasClaimSchema,
  ALLOWED_ACCENT_COLORS,
} from "@/lib/validations/profile";

describe("profileUpdateSchema", () => {
  test("accepts a fully populated valid payload", () => {
    const r = profileUpdateSchema.safeParse({
      profileEnabled: true,
      publicSlug: "jane-doe",
      arbiterTitle: "International Arbiter",
      arbiterFederation: "GER",
      bio: "Hello world",
      avatarUrl: "https://example.com/me.jpg",
      bannerUrl: "https://example.com/banner.jpg",
      accentColor: ALLOWED_ACCENT_COLORS[2],
      socialLinks: {
        website: "https://example.com",
        linkedin: "https://www.linkedin.com/in/jane",
        lichess: "janedoe",
        chesscom: "janedoe",
      },
    });
    expect(r.success).toBe(true);
  });

  test("accepts a partial payload (only one field)", () => {
    const r = profileUpdateSchema.safeParse({ profileEnabled: false });
    expect(r.success).toBe(true);
  });

  test("rejects unknown keys (strict)", () => {
    const r = profileUpdateSchema.safeParse({ unknownKey: "x" });
    expect(r.success).toBe(false);
  });

  test("rejects slug with uppercase", () => {
    const r = profileUpdateSchema.safeParse({ publicSlug: "Jane-Doe" });
    expect(r.success).toBe(false);
  });

  test("rejects slug shorter than 3 chars", () => {
    const r = profileUpdateSchema.safeParse({ publicSlug: "jd" });
    expect(r.success).toBe(false);
  });

  test("rejects slug longer than 80 chars", () => {
    const long = "a".repeat(81);
    const r = profileUpdateSchema.safeParse({ publicSlug: long });
    expect(r.success).toBe(false);
  });

  test("rejects slug with spaces", () => {
    const r = profileUpdateSchema.safeParse({ publicSlug: "jane doe" });
    expect(r.success).toBe(false);
  });

  test("rejects non-https avatar URL", () => {
    const r = profileUpdateSchema.safeParse({
      avatarUrl: "http://example.com/me.jpg",
    });
    expect(r.success).toBe(false);
  });

  test("accepts null avatar URL (clearing)", () => {
    const r = profileUpdateSchema.safeParse({ avatarUrl: null });
    expect(r.success).toBe(true);
  });

  test("rejects bio over 1000 chars", () => {
    const r = profileUpdateSchema.safeParse({ bio: "a".repeat(1001) });
    expect(r.success).toBe(false);
  });

  test("rejects accent color outside allowed palette", () => {
    const r = profileUpdateSchema.safeParse({ accentColor: "#abcdef" });
    expect(r.success).toBe(false);
  });

  test("accepts empty string lichess username", () => {
    // Empty strings are tolerated in social link fields so the form can clear them.
    const r = profileUpdateSchema.safeParse({
      socialLinks: { lichess: "" },
    });
    expect(r.success).toBe(true);
  });

  test("rejects non-https website in socialLinks", () => {
    const r = profileUpdateSchema.safeParse({
      socialLinks: { website: "http://insecure.example" },
    });
    expect(r.success).toBe(false);
  });
});

describe("aliasClaimSchema", () => {
  test("accepts aliasId only", () => {
    const r = aliasClaimSchema.safeParse({ aliasId: "abc" });
    expect(r.success).toBe(true);
  });

  test("accepts rawName only", () => {
    const r = aliasClaimSchema.safeParse({ rawName: "Müller, Martin" });
    expect(r.success).toBe(true);
  });

  test("rejects empty body", () => {
    const r = aliasClaimSchema.safeParse({});
    expect(r.success).toBe(false);
  });

  test("rejects rawName over 200 chars", () => {
    const r = aliasClaimSchema.safeParse({ rawName: "a".repeat(201) });
    expect(r.success).toBe(false);
  });
});
