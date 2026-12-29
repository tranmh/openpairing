import { describe, expect, it } from "vitest";
import { isSuperAdmin } from "../roles";

describe("isSuperAdmin", () => {
  it("only SUPER_ADMIN; default deny", () => {
    expect(isSuperAdmin("SUPER_ADMIN")).toBe(true);
    for (const r of ["ADMIN", "ARBITER", "PLAYER", "VIEWER", "super_admin", "", null, undefined]) expect(isSuperAdmin(r)).toBe(false);
  });
});
