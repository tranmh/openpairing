// src/lib/__tests__/db-errors.test.ts
import { describe, it, expect } from "vitest";
import { isRecordNotFound, isUniqueViolation } from "../db-errors";

describe("isUniqueViolation", () => {
  it("returns true for a Prisma P2002 error", () => {
    expect(isUniqueViolation({ code: "P2002" })).toBe(true);
  });

  it("returns true for a P2002 error carrying extra Prisma metadata", () => {
    expect(
      isUniqueViolation({
        code: "P2002",
        clientVersion: "7.0.0",
        meta: { target: ["email"] },
      }),
    ).toBe(true);
  });

  it("returns false for a different Prisma error code", () => {
    expect(isUniqueViolation({ code: "P2025" })).toBe(false);
  });

  it("returns false for a plain Error instance (non-Prisma)", () => {
    expect(isUniqueViolation(new Error("boom"))).toBe(false);
  });

  it("returns false for an object without a code property", () => {
    expect(isUniqueViolation({ message: "no code here" })).toBe(false);
  });

  it("returns false for null", () => {
    expect(isUniqueViolation(null)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isUniqueViolation(undefined)).toBe(false);
  });

  it("returns false for a string", () => {
    expect(isUniqueViolation("P2002")).toBe(false);
  });

  it("returns false for a number", () => {
    expect(isUniqueViolation(2002)).toBe(false);
  });

  it("returns false when code is P2002 but not a string (type confusion)", () => {
    expect(isUniqueViolation({ code: 2002 })).toBe(false);
  });
});

// Same predicate the routes carried locally (players/[playerId], teams/[teamId],
// subgroups/[subgroupId]): an Error instance whose `code` is P2025.
describe("isRecordNotFound", () => {
  const prismaError = (code: unknown) => Object.assign(new Error("prisma"), { code });

  it("returns true for a Prisma P2025 error (record to update/delete not found)", () => {
    expect(isRecordNotFound(prismaError("P2025"))).toBe(true);
  });

  it("returns true for a P2025 error carrying extra Prisma metadata", () => {
    const err = Object.assign(new Error("prisma"), {
      code: "P2025",
      clientVersion: "7.0.0",
      meta: { cause: "Record to update not found." },
    });
    expect(isRecordNotFound(err)).toBe(true);
  });

  it("returns false for a different Prisma error code", () => {
    expect(isRecordNotFound(prismaError("P2002"))).toBe(false);
  });

  it("returns false for a plain object with code P2025 (not an Error, as the local checks required)", () => {
    expect(isRecordNotFound({ code: "P2025" })).toBe(false);
  });

  it("returns false for an Error without a code", () => {
    expect(isRecordNotFound(new Error("boom"))).toBe(false);
  });

  it("returns false when code is P2025 but not a string", () => {
    expect(isRecordNotFound(prismaError(2025))).toBe(false);
  });

  it.each([null, undefined, "P2025", 2025])("returns false for %s", (value) => {
    expect(isRecordNotFound(value)).toBe(false);
  });
});
