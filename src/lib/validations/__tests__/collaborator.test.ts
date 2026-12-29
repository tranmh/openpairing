import { describe, test, expect } from "vitest";
import { addCollaboratorSchema, updateCollaboratorSchema } from "../collaborator";

describe("addCollaboratorSchema", () => {
  test("accepts valid FULL permission", () => {
    const result = addCollaboratorSchema.safeParse({ userId: "user-1", permission: "FULL" });
    expect(result.success).toBe(true);
  });

  test("accepts valid OPERATIONS permission", () => {
    const result = addCollaboratorSchema.safeParse({ userId: "user-1", permission: "OPERATIONS" });
    expect(result.success).toBe(true);
  });

  test("rejects empty userId", () => {
    const result = addCollaboratorSchema.safeParse({ userId: "", permission: "FULL" });
    expect(result.success).toBe(false);
  });

  test("rejects missing userId", () => {
    const result = addCollaboratorSchema.safeParse({ permission: "FULL" });
    expect(result.success).toBe(false);
  });

  test("rejects missing permission", () => {
    const result = addCollaboratorSchema.safeParse({ userId: "user-1" });
    expect(result.success).toBe(false);
  });

  test("rejects invalid permission value", () => {
    const result = addCollaboratorSchema.safeParse({ userId: "user-1", permission: "ADMIN" });
    expect(result.success).toBe(false);
  });

  test("rejects permission value OWNER", () => {
    const result = addCollaboratorSchema.safeParse({ userId: "user-1", permission: "OWNER" });
    expect(result.success).toBe(false);
  });

  test("strips unknown fields", () => {
    const result = addCollaboratorSchema.safeParse({
      userId: "user-1",
      permission: "FULL",
      extraField: "should be stripped",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).not.toHaveProperty("extraField");
    }
  });
});

describe("updateCollaboratorSchema", () => {
  test("accepts FULL", () => {
    const result = updateCollaboratorSchema.safeParse({ permission: "FULL" });
    expect(result.success).toBe(true);
  });

  test("accepts OPERATIONS", () => {
    const result = updateCollaboratorSchema.safeParse({ permission: "OPERATIONS" });
    expect(result.success).toBe(true);
  });

  test("rejects missing permission", () => {
    const result = updateCollaboratorSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  test("rejects invalid permission", () => {
    const result = updateCollaboratorSchema.safeParse({ permission: "PLAYER" });
    expect(result.success).toBe(false);
  });
});
