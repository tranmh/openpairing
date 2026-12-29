import { describe, it, expect } from "vitest";
import { toEventDbData } from "../event-data";
import { eventFormSchema, eventDefaults } from "../event";
import type { EventFormValues } from "../event";

function parseAndTransform(overrides: Partial<EventFormValues> = {}) {
  const validated = eventFormSchema.parse({ ...eventDefaults, name: "Demo Event", ...overrides });
  return toEventDbData(validated);
}

describe("toEventDbData", () => {
  describe("date conversions", () => {
    it("converts dateFrom string to Date", () => {
      const result = parseAndTransform({ dateFrom: "2026-05-02" });
      expect(result.dateFrom).toBeInstanceOf(Date);
      expect(result.dateFrom!.toISOString()).toContain("2026-05-02");
    });

    it("converts dateTo string to Date", () => {
      const result = parseAndTransform({ dateTo: "2026-05-04" });
      expect(result.dateTo).toBeInstanceOf(Date);
      expect(result.dateTo!.toISOString()).toContain("2026-05-04");
    });

    it("nulls empty dateFrom", () => {
      const result = parseAndTransform({ dateFrom: "" });
      expect(result.dateFrom).toBeNull();
    });

    it("nulls empty dateTo", () => {
      const result = parseAndTransform({ dateTo: "" });
      expect(result.dateTo).toBeNull();
    });
  });

  describe("empty string normalization", () => {
    it("nulls empty location", () => {
      const result = parseAndTransform({ location: "" });
      expect(result.location).toBeNull();
    });

    it("nulls empty description", () => {
      const result = parseAndTransform({ description: "" });
      expect(result.description).toBeNull();
    });

    it("nulls empty organizer", () => {
      const result = parseAndTransform({ organizer: "" });
      expect(result.organizer).toBeNull();
    });

    it("nulls empty website", () => {
      const result = parseAndTransform({ website: "" });
      expect(result.website).toBeNull();
    });

    it("nulls empty email", () => {
      const result = parseAndTransform({ email: "" });
      expect(result.email).toBeNull();
    });

    it("nulls empty heroImageUrl", () => {
      const result = parseAndTransform({ heroImageUrl: "" });
      expect(result.heroImageUrl).toBeNull();
    });

    it("preserves non-empty values", () => {
      const result = parseAndTransform({
        location: "Zürich",
        description: "A weekend event.",
        organizer: "Zürcher SG",
        website: "https://example.com",
        email: "info@example.com",
        heroImageUrl: "https://cdn.example.com/poster.jpg",
      });
      expect(result.location).toBe("Zürich");
      expect(result.description).toBe("A weekend event.");
      expect(result.organizer).toBe("Zürcher SG");
      expect(result.website).toBe("https://example.com");
      expect(result.email).toBe("info@example.com");
      expect(result.heroImageUrl).toBe("https://cdn.example.com/poster.jpg");
    });
  });

  describe("publicSlug auto-generation", () => {
    it("auto-generates a slug when blank", () => {
      const result = parseAndTransform({ publicSlug: "" });
      expect(result.publicSlug).toBeTypeOf("string");
      expect(result.publicSlug.length).toBeGreaterThanOrEqual(3);
      expect(result.publicSlug).toMatch(/^[a-z0-9-]+$/);
    });

    it("preserves an explicit slug", () => {
      const result = parseAndTransform({ publicSlug: "zuerich-open-2026" });
      expect(result.publicSlug).toBe("zuerich-open-2026");
    });

    it("derives the auto-slug from the name", () => {
      const result = parseAndTransform({ name: "Zürich Open 2026", publicSlug: "" });
      expect(result.publicSlug).toMatch(/^zuerich-open-2026/);
    });
  });

  describe("coordinates", () => {
    it("preserves valid lat/long", () => {
      const result = parseAndTransform({ latitude: 47.37, longitude: 8.54 });
      expect(result.latitude).toBe(47.37);
      expect(result.longitude).toBe(8.54);
    });

    it("preserves null lat/long", () => {
      const result = parseAndTransform({ latitude: null, longitude: null });
      expect(result.latitude).toBeNull();
      expect(result.longitude).toBeNull();
    });
  });
});
