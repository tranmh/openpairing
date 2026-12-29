import { describe, it, expect } from "vitest";
import { eventFormSchema, eventDefaults } from "../event";
import type { EventFormValues } from "../event";

function makeInput(overrides: Partial<EventFormValues> = {}): EventFormValues {
  return { ...eventDefaults, name: "Demo Event", ...overrides };
}

describe("eventFormSchema", () => {
  describe("required fields", () => {
    it("requires a name", () => {
      const result = eventFormSchema.safeParse({ ...eventDefaults, name: "" });
      expect(result.success).toBe(false);
    });

    it("accepts the minimum valid input", () => {
      const result = eventFormSchema.safeParse(makeInput());
      expect(result.success).toBe(true);
    });

    it("rejects names over 200 chars", () => {
      const result = eventFormSchema.safeParse(makeInput({ name: "x".repeat(201) }));
      expect(result.success).toBe(false);
    });
  });

  describe("publicSlug", () => {
    it("accepts an empty slug (auto-gen later)", () => {
      const result = eventFormSchema.safeParse(makeInput({ publicSlug: "" }));
      expect(result.success).toBe(true);
    });

    it("accepts a valid lowercase slug", () => {
      const result = eventFormSchema.safeParse(makeInput({ publicSlug: "zuerich-open-2026" }));
      expect(result.success).toBe(true);
    });

    it("rejects slug with uppercase", () => {
      const result = eventFormSchema.safeParse(makeInput({ publicSlug: "Zuerich-Open" }));
      expect(result.success).toBe(false);
    });

    it("rejects slug with spaces", () => {
      const result = eventFormSchema.safeParse(makeInput({ publicSlug: "zuerich open" }));
      expect(result.success).toBe(false);
    });

    it("rejects slug shorter than 3 chars", () => {
      const result = eventFormSchema.safeParse(makeInput({ publicSlug: "ab" }));
      expect(result.success).toBe(false);
    });

    it("rejects slug longer than 80 chars", () => {
      const result = eventFormSchema.safeParse(makeInput({ publicSlug: "a".repeat(81) }));
      expect(result.success).toBe(false);
    });
  });

  describe("date pair", () => {
    it("accepts equal dateFrom and dateTo", () => {
      const result = eventFormSchema.safeParse(
        makeInput({ dateFrom: "2026-05-02", dateTo: "2026-05-02" }),
      );
      expect(result.success).toBe(true);
    });

    it("accepts dateTo after dateFrom", () => {
      const result = eventFormSchema.safeParse(
        makeInput({ dateFrom: "2026-05-02", dateTo: "2026-05-04" }),
      );
      expect(result.success).toBe(true);
    });

    it("rejects dateTo before dateFrom", () => {
      const result = eventFormSchema.safeParse(
        makeInput({ dateFrom: "2026-05-04", dateTo: "2026-05-02" }),
      );
      expect(result.success).toBe(false);
    });

    it("accepts only dateFrom", () => {
      const result = eventFormSchema.safeParse(makeInput({ dateFrom: "2026-05-02" }));
      expect(result.success).toBe(true);
    });

    it("accepts only dateTo", () => {
      const result = eventFormSchema.safeParse(makeInput({ dateTo: "2026-05-04" }));
      expect(result.success).toBe(true);
    });

    it("accepts both empty", () => {
      const result = eventFormSchema.safeParse(makeInput({ dateFrom: "", dateTo: "" }));
      expect(result.success).toBe(true);
    });
  });

  describe("optional fields", () => {
    it("accepts a valid email", () => {
      const result = eventFormSchema.safeParse(makeInput({ email: "info@example.com" }));
      expect(result.success).toBe(true);
    });

    it("accepts an empty email", () => {
      const result = eventFormSchema.safeParse(makeInput({ email: "" }));
      expect(result.success).toBe(true);
    });

    it("rejects malformed email", () => {
      const result = eventFormSchema.safeParse(makeInput({ email: "not-an-email" }));
      expect(result.success).toBe(false);
    });

    it("accepts coordinates within range", () => {
      const result = eventFormSchema.safeParse(
        makeInput({ latitude: 47.37, longitude: 8.54 }),
      );
      expect(result.success).toBe(true);
    });

    it("rejects out-of-range latitude", () => {
      const result = eventFormSchema.safeParse(makeInput({ latitude: 91 }));
      expect(result.success).toBe(false);
    });

    it("rejects out-of-range longitude", () => {
      const result = eventFormSchema.safeParse(makeInput({ longitude: -181 }));
      expect(result.success).toBe(false);
    });

    it("accepts a valid heroImageUrl", () => {
      const result = eventFormSchema.safeParse(
        makeInput({ heroImageUrl: "https://example.com/poster.jpg" }),
      );
      expect(result.success).toBe(true);
    });

    it("rejects malformed heroImageUrl", () => {
      const result = eventFormSchema.safeParse(makeInput({ heroImageUrl: "not-a-url" }));
      expect(result.success).toBe(false);
    });

    it("accepts an empty heroImageUrl", () => {
      const result = eventFormSchema.safeParse(makeInput({ heroImageUrl: "" }));
      expect(result.success).toBe(true);
    });

    it("rejects description over 5000 chars", () => {
      const result = eventFormSchema.safeParse(makeInput({ description: "x".repeat(5001) }));
      expect(result.success).toBe(false);
    });
  });
});
