import { describe, it, expect } from "vitest";
import { buildRssFeed } from "../rss";

const T = {
  id: "t1",
  name: "Spring Open",
  publicSlug: "spring-open",
  status: "IN_PROGRESS",
  type: "SWISS",
  location: "Berlin",
  dateFrom: new Date("2026-05-01T00:00:00Z"),
  dateTo: new Date("2026-05-03T00:00:00Z"),
  createdAt: new Date("2026-04-01T00:00:00Z"),
  updatedAt: new Date("2026-04-25T12:00:00Z"),
  organizer: "Berlin Chess Club",
};

describe("buildRssFeed", () => {
  it("produces a well-formed RSS 2.0 document", () => {
    const xml = buildRssFeed([T], "https://example.com");
    expect(xml).toMatch(/^<\?xml version="1\.0"/);
    expect(xml).toContain("<rss");
    expect(xml).toContain("<channel>");
    expect(xml).toContain("<item>");
    expect(xml).toContain("<title>");
  });

  it("includes the tournament title and link", () => {
    const xml = buildRssFeed([T], "https://example.com");
    expect(xml).toContain("Spring Open");
    expect(xml).toContain("https://example.com/public/tournaments/spring-open");
  });

  it("falls back to id when publicSlug is null", () => {
    const xml = buildRssFeed([{ ...T, publicSlug: null }], "https://example.com");
    expect(xml).toContain("https://example.com/public/tournaments/t1");
  });

  it("encodes status / type / location into the description summary", () => {
    const xml = buildRssFeed([T], "https://example.com");
    expect(xml).toMatch(/IN_PROGRESS/);
    expect(xml).toMatch(/SWISS/);
    expect(xml).toMatch(/Berlin/);
  });

  it("renders an empty channel when there are no items", () => {
    const xml = buildRssFeed([], "https://example.com");
    expect(xml).toContain("<channel>");
    expect(xml).not.toContain("<item>");
  });
});
