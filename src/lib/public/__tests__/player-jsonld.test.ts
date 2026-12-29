/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { buildPlayerJsonLd, serializeJsonLd } from "../player-jsonld";

describe("buildPlayerJsonLd", () => {
  test("builds a minimal valid Person with only name + url", () => {
    const jsonLd = buildPlayerJsonLd({
      name: "Max Mustermann",
      url: "https://openpairing.org/public/players/fide-12991295",
    });

    expect(jsonLd).toEqual({
      "@context": "https://schema.org",
      "@type": "Person",
      name: "Max Mustermann",
      url: "https://openpairing.org/public/players/fide-12991295",
    });
  });

  test("omits title/club/ratings entirely when not provided (no null placeholders)", () => {
    const jsonLd = buildPlayerJsonLd({
      name: "Max Mustermann",
      url: "https://openpairing.org/public/players/fide-12991295",
    });

    expect(jsonLd).not.toHaveProperty("honorificPrefix");
    expect(jsonLd).not.toHaveProperty("affiliation");
    expect(jsonLd).not.toHaveProperty("additionalProperty");
  });

  test("omits title/club when explicitly null", () => {
    const jsonLd = buildPlayerJsonLd({
      name: "Max Mustermann",
      title: null,
      club: null,
      url: "https://openpairing.org/public/players/fide-12991295",
    });

    expect(jsonLd).not.toHaveProperty("honorificPrefix");
    expect(jsonLd).not.toHaveProperty("affiliation");
  });

  test("sets honorificPrefix from the FIDE title", () => {
    const jsonLd = buildPlayerJsonLd({
      name: "Max Mustermann",
      title: "IM",
      url: "https://openpairing.org/public/players/fide-12991295",
    });

    expect(jsonLd.honorificPrefix).toBe("IM");
  });

  test("sets affiliation as a schema.org Organization from club", () => {
    const jsonLd = buildPlayerJsonLd({
      name: "Max Mustermann",
      club: "SC Musterstadt",
      url: "https://openpairing.org/public/players/fide-12991295",
    });

    expect(jsonLd.affiliation).toEqual({ "@type": "Organization", name: "SC Musterstadt" });
  });

  test("maps ratings to additionalProperty as PropertyValue entries", () => {
    const jsonLd = buildPlayerJsonLd({
      name: "Max Mustermann",
      url: "https://openpairing.org/public/players/fide-12991295",
      ratings: [
        { label: "DWZ", value: 1800 },
        { label: "FIDE Standard", value: 1900 },
      ],
    });

    expect(jsonLd.additionalProperty).toEqual([
      { "@type": "PropertyValue", name: "DWZ", value: 1800 },
      { "@type": "PropertyValue", name: "FIDE Standard", value: 1900 },
    ]);
  });

  test("omits additionalProperty for an empty ratings array", () => {
    const jsonLd = buildPlayerJsonLd({
      name: "Max Mustermann",
      url: "https://openpairing.org/public/players/fide-12991295",
      ratings: [],
    });

    expect(jsonLd).not.toHaveProperty("additionalProperty");
  });

  test("builds a full Person with all optional fields present", () => {
    const jsonLd = buildPlayerJsonLd({
      name: "Max Mustermann",
      title: "GM",
      club: "SC Musterstadt",
      url: "https://openpairing.org/public/players/fide-12991295",
      ratings: [{ label: "DWZ", value: 2200 }],
    });

    expect(jsonLd).toEqual({
      "@context": "https://schema.org",
      "@type": "Person",
      name: "Max Mustermann",
      url: "https://openpairing.org/public/players/fide-12991295",
      honorificPrefix: "GM",
      affiliation: { "@type": "Organization", name: "SC Musterstadt" },
      additionalProperty: [{ "@type": "PropertyValue", name: "DWZ", value: 2200 }],
    });
  });
});

describe("serializeJsonLd", () => {
  test("produces valid JSON that round-trips through JSON.parse", () => {
    const jsonLd = buildPlayerJsonLd({
      name: "Max Mustermann",
      url: "https://openpairing.org/public/players/fide-12991295",
    });

    const serialized = serializeJsonLd(jsonLd);
    expect(JSON.parse(serialized.replace(/\\u003c/g, "<"))).toEqual(jsonLd);
  });

  test("escapes '<' so a </script> sequence embedded in data can't close the script tag", () => {
    const jsonLd = buildPlayerJsonLd({
      name: 'Max</script><script>alert(1)</script>',
      url: "https://openpairing.org/public/players/fide-12991295",
    });

    const serialized = serializeJsonLd(jsonLd);
    expect(serialized).not.toContain("</script>");
    expect(serialized).not.toContain("<script>");
    expect(serialized).toContain("\\u003c");
  });

  test("does not alter '>' or other characters", () => {
    const serialized = serializeJsonLd({ a: "1 > 0 and 1 < 2" });
    expect(serialized).toBe('{"a":"1 > 0 and 1 \\u003c 2"}');
  });
});
