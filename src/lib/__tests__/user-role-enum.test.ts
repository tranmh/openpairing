import { describe, it, expect } from "vitest";
import { UserRole } from "@/generated/prisma/enums";

describe("UserRole enum (generated)", () => {
  it("contains all five required role values", () => {
    // Sanity guard against accidental enum re-orderings or removals between
    // the schema and the generated client. The five-role policy is described
    // in docs/plans/role-separation.md.
    expect(UserRole.ADMIN).toBe("ADMIN");
    expect(UserRole.ARBITER).toBe("ARBITER");
    expect(UserRole.PLAYER).toBe("PLAYER");
    expect(UserRole.SUPER_ADMIN).toBe("SUPER_ADMIN");
    expect(UserRole.VIEWER).toBe("VIEWER");
  });

  it("has exactly five distinct values", () => {
    const values = Object.values(UserRole);
    expect(new Set(values).size).toBe(5);
  });
});
