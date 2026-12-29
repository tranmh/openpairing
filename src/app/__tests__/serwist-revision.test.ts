/// <reference types="vitest/globals" />
import { getRevision } from "../serwist/revision";

describe("getRevision", () => {
  it("returns a non-empty string", () => {
    const revision = getRevision();
    expect(revision).toBeTruthy();
    expect(typeof revision).toBe("string");
  });

  it("returns a git commit hash in a git repo", () => {
    const revision = getRevision();
    // Should be a 40-char hex string (full SHA)
    expect(revision).toMatch(/^[a-f0-9]{40}$/);
  });

  it("does not contain whitespace or newlines", () => {
    const revision = getRevision();
    expect(revision).not.toMatch(/\s/);
  });

  it("returns consistent results across calls", () => {
    const rev1 = getRevision();
    const rev2 = getRevision();
    expect(rev1).toBe(rev2);
  });
});
