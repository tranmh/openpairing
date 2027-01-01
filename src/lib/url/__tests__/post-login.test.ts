import { describe, it, expect } from "vitest";
import { safeRedirectPath, roleHomePath, postLoginPath } from "../post-login";

describe("safeRedirectPath", () => {
  it.each([
    ["/tournaments/new", "/tournaments/new"],
    ["/tournaments?tab=mine", "/tournaments?tab=mine"],
    ["/me", "/me"],
  ])("accepts same-origin path %s", (raw, expected) => {
    expect(safeRedirectPath(raw)).toBe(expected);
  });

  it.each([
    [null],
    [undefined],
    [""],
    ["tournaments"],
    ["//evil.com/x"],
    ["/\\evil.com"],
    ["\\\\evil.com"],
    ["https://evil.com/"],
    ["javascript:alert(1)"],
    ["/login"],
    ["/login?next=/me"],
  ])("rejects %s", (raw) => {
    expect(safeRedirectPath(raw)).toBeNull();
  });
});

describe("roleHomePath", () => {
  it("routes admins to /admin, everyone else to /tournaments", () => {
    expect(roleHomePath("SUPER_ADMIN")).toBe("/admin");
    expect(roleHomePath("ADMIN")).toBe("/admin");
    expect(roleHomePath("PLAYER")).toBe("/tournaments");
    expect(roleHomePath("ARBITER")).toBe("/tournaments");
    expect(roleHomePath(undefined)).toBe("/tournaments");
  });
});

describe("postLoginPath", () => {
  it("prefers a safe next path over the role home", () => {
    expect(postLoginPath("ARBITER", "/tournaments/new")).toBe("/tournaments/new");
  });

  it("falls back to the role home when next is missing or unsafe", () => {
    expect(postLoginPath("ARBITER", null)).toBe("/tournaments");
    expect(postLoginPath("ADMIN", "https://evil.com")).toBe("/admin");
  });
});
