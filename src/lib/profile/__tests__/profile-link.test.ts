import { describe, it, expect } from "vitest";
import { publicProfileHref } from "../profile-link";

describe("publicProfileHref", () => {
  it("prefers the FIDE id", () => {
    expect(publicProfileHref({ fideId: "4600100", pkz: "1", dwzIndex: 2 })).toBe(
      "/public/players/fide-4600100",
    );
  });

  it("uses the dsb pkz+index combo when no FIDE id", () => {
    expect(publicProfileHref({ pkz: "10-029", dwzIndex: 5 })).toBe(
      "/public/players/dsb-10-029-5",
    );
  });

  it("requires both pkz and dwzIndex for the dsb key", () => {
    expect(publicProfileHref({ pkz: "123", dwzIndex: null, nationalId: "X" })).toBe(
      "/public/players/nat-X",
    );
  });

  it("falls back to the national id", () => {
    expect(publicProfileHref({ nationalId: "ABC" })).toBe("/public/players/nat-ABC");
  });

  it("returns null when nothing identifies the player", () => {
    expect(publicProfileHref({})).toBeNull();
    expect(publicProfileHref({ fideId: null, pkz: null, nationalId: null })).toBeNull();
  });
});
