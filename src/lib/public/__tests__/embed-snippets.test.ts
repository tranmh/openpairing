/// <reference types="vitest/globals" />
import { describe, it, expect } from "vitest";
import {
  applyBadgeUrlOptions,
  badgeTypesForRatings,
  buildBadgeUrl,
  buildBbcodeSnippet,
  buildEmbedSnippets,
  buildHtmlSnippet,
  buildMarkdownSnippet,
  buildProfileUrl,
  canEmbedBadge,
} from "../embed-snippets";

const input = {
  badgeUrl: "https://openpairing.org/api/public/players/dsb-10-029-1/badge.svg",
  profileUrl: "https://openpairing.org/public/players/dsb-10-029-1",
  altText: "Mustermann, Max — DWZ 1874",
};

describe("buildHtmlSnippet", () => {
  it("wraps the badge image in a link to the profile", () => {
    const html = buildHtmlSnippet(input);
    expect(html).toContain(`href="${input.profileUrl}"`);
    expect(html).toContain(`src="${input.badgeUrl}"`);
    expect(html).toMatch(/^<a /);
    expect(html.trim().endsWith("</a>")).toBe(true);
  });

  it("carries alt text, and intrinsic height to avoid layout shift", () => {
    const html = buildHtmlSnippet(input);
    expect(html).toContain('alt="Mustermann, Max — DWZ 1874"');
    expect(html).toContain('height="20"');
  });

  it("escapes HTML-special characters in the alt text", () => {
    const html = buildHtmlSnippet({
      ...input,
      altText: 'Tom & "Jerry" <script>alert(1)</script>',
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&amp;");
    expect(html).toContain("&quot;");
    expect(html).toContain("&lt;script&gt;");
    // The alt attribute must stay a single attribute.
    expect(html.match(/alt="/g)).toHaveLength(1);
  });

  it("escapes ampersands in the URLs (query strings are valid HTML then)", () => {
    const html = buildHtmlSnippet({
      ...input,
      badgeUrl: `${input.badgeUrl}?type=elo&trend=0`,
    });
    expect(html).toContain("?type=elo&amp;trend=0");
    expect(html).not.toContain("&trend=0");
  });

  it("is a single line (paste-friendly into any CMS)", () => {
    expect(buildHtmlSnippet(input).includes("\n")).toBe(false);
  });

  it("marks the link as external-safe but keeps the backlink followable", () => {
    // The whole point is a followable backlink: no rel=nofollow.
    expect(buildHtmlSnippet(input)).not.toContain("nofollow");
  });
});

describe("buildMarkdownSnippet", () => {
  it("produces a linked image", () => {
    expect(buildMarkdownSnippet(input)).toBe(
      `[![Mustermann, Max — DWZ 1874](${input.badgeUrl})](${input.profileUrl})`,
    );
  });

  it("escapes brackets in the alt text so the link does not break", () => {
    const md = buildMarkdownSnippet({ ...input, altText: "Max [DWZ] 1874" });
    expect(md).toContain("Max \\[DWZ\\] 1874");
  });

  it("percent-encodes spaces and parentheses in URLs", () => {
    const md = buildMarkdownSnippet({
      ...input,
      badgeUrl: "https://example.org/a b(c).svg",
    });
    expect(md).toContain("a%20b%28c%29.svg");
    expect(md).not.toContain("a b(c)");
  });

  it("leaves an already-encoded URL untouched (no double encoding)", () => {
    const md = buildMarkdownSnippet({
      ...input,
      badgeUrl: `${input.badgeUrl}?type=elo&trend=0`,
    });
    expect(md).toContain("?type=elo&trend=0");
    expect(md).not.toContain("%26");
  });
});

describe("buildBbcodeSnippet", () => {
  it("produces [url=…][img]…[/img][/url]", () => {
    expect(buildBbcodeSnippet(input)).toBe(
      `[url=${input.profileUrl}][img]${input.badgeUrl}[/img][/url]`,
    );
  });

  it("strips brackets from URLs — BBCode has no escape mechanism", () => {
    const bb = buildBbcodeSnippet({
      ...input,
      badgeUrl: "https://example.org/a[1].svg",
    });
    expect(bb).not.toContain("[1]");
    expect(bb).toContain("%5B1%5D");
  });

  it("does not leak the alt text (BBCode [img] has no alt)", () => {
    expect(buildBbcodeSnippet({ ...input, altText: "SECRET" })).not.toContain(
      "SECRET",
    );
  });
});

describe("buildEmbedSnippets", () => {
  it("returns all three formats keyed by name", () => {
    const snippets = buildEmbedSnippets(input);
    expect(Object.keys(snippets).sort()).toEqual([
      "bbcode",
      "html",
      "markdown",
    ]);
    expect(snippets.html).toBe(buildHtmlSnippet(input));
    expect(snippets.markdown).toBe(buildMarkdownSnippet(input));
    expect(snippets.bbcode).toBe(buildBbcodeSnippet(input));
  });
});

describe("buildBadgeUrl", () => {
  const baseUrl = "https://openpairing.org";

  it("builds the canonical badge URL with no query when defaults apply", () => {
    expect(buildBadgeUrl({ baseUrl, slugOrId: "dsb-10-029-1" })).toBe(
      "https://openpairing.org/api/public/players/dsb-10-029-1/badge.svg",
    );
  });

  it("appends only the non-default query params", () => {
    expect(
      buildBadgeUrl({ baseUrl, slugOrId: "fide-1503014", type: "rapid" }),
    ).toBe(
      "https://openpairing.org/api/public/players/fide-1503014/badge.svg?type=rapid",
    );
    expect(
      buildBadgeUrl({ baseUrl, slugOrId: "fide-1503014", trend: false }),
    ).toBe(
      "https://openpairing.org/api/public/players/fide-1503014/badge.svg?trend=0",
    );
    expect(
      buildBadgeUrl({
        baseUrl,
        slugOrId: "fide-1503014",
        type: "blitz",
        trend: false,
      }),
    ).toBe(
      "https://openpairing.org/api/public/players/fide-1503014/badge.svg?type=blitz&trend=0",
    );
  });

  it("omits trend=1 because it is the default", () => {
    expect(
      buildBadgeUrl({ baseUrl, slugOrId: "dsb-10-029-1", trend: true }),
    ).not.toContain("trend");
  });

  it("URL-encodes the slug", () => {
    expect(buildBadgeUrl({ baseUrl, slugOrId: "nat-10 029/1" })).toContain(
      "/players/nat-10%20029%2F1/badge.svg",
    );
  });

  it("tolerates a trailing slash on the base URL", () => {
    expect(buildBadgeUrl({ baseUrl: `${baseUrl}/`, slugOrId: "x" })).toBe(
      "https://openpairing.org/api/public/players/x/badge.svg",
    );
  });
});

describe("applyBadgeUrlOptions", () => {
  const url = "https://openpairing.org/api/public/players/dsb-10-029-1/badge.svg";

  it("returns the canonical URL for the default options", () => {
    expect(applyBadgeUrlOptions(url)).toBe(url);
    expect(applyBadgeUrlOptions(url, { type: "auto", trend: true })).toBe(url);
  });

  it("sets an explicit type and drops it again for auto", () => {
    const withType = applyBadgeUrlOptions(url, { type: "blitz" });
    expect(withType).toBe(`${url}?type=blitz`);
    expect(applyBadgeUrlOptions(withType, { type: "auto" })).toBe(url);
  });

  it("adds trend=0 and removes it again", () => {
    const off = applyBadgeUrlOptions(url, { trend: false });
    expect(off).toBe(`${url}?trend=0`);
    expect(applyBadgeUrlOptions(off, { trend: true })).toBe(url);
  });

  it("combines both options", () => {
    expect(applyBadgeUrlOptions(url, { type: "rapid", trend: false })).toBe(
      `${url}?type=rapid&trend=0`,
    );
  });

  it("overwrites a type the server already put on the URL", () => {
    expect(
      applyBadgeUrlOptions(`${url}?type=dwz`, { type: "elo" }),
    ).toBe(`${url}?type=elo`);
  });

  it("preserves unrelated query params", () => {
    expect(applyBadgeUrlOptions(`${url}?style=flat-square`, { type: "elo" })).toBe(
      `${url}?style=flat-square&type=elo`,
    );
  });

  it("hands back a malformed URL untouched instead of throwing", () => {
    expect(applyBadgeUrlOptions("/api/public/players/x/badge.svg")).toBe(
      "/api/public/players/x/badge.svg",
    );
  });
});

describe("buildProfileUrl", () => {
  it("points at the public player profile", () => {
    expect(
      buildProfileUrl({ baseUrl: "https://openpairing.org", slugOrId: "dsb-1-2" }),
    ).toBe("https://openpairing.org/public/players/dsb-1-2");
  });

  it("URL-encodes the slug and tolerates a trailing slash", () => {
    expect(
      buildProfileUrl({ baseUrl: "http://localhost:3000/", slugOrId: "a b" }),
    ).toBe("http://localhost:3000/public/players/a%20b");
  });
});

describe("badgeTypesForRatings", () => {
  it("offers only the types the player actually has, in picker order", () => {
    expect(
      badgeTypesForRatings({ DWZ: 1874, FIDE_STANDARD: 1950 }),
    ).toEqual(["dwz", "elo"]);
    expect(
      badgeTypesForRatings({ FIDE_BLITZ: 1820, FIDE_RAPID: 1900 }),
    ).toEqual(["rapid", "blitz"]);
  });

  it("offers all four when the player has all four", () => {
    expect(
      badgeTypesForRatings({
        DWZ: 1874,
        FIDE_STANDARD: 1950,
        FIDE_RAPID: 1900,
        FIDE_BLITZ: 1820,
      }),
    ).toEqual(["dwz", "elo", "rapid", "blitz"]);
  });

  it("returns undefined (= offer all four) when no rating is known", () => {
    expect(badgeTypesForRatings({})).toBeUndefined();
    expect(
      badgeTypesForRatings({ DWZ: null, FIDE_STANDARD: undefined }),
    ).toBeUndefined();
  });

  it("keeps a rating of 0 — it is a real list entry, not a missing one", () => {
    // The badge itself renders 0 as "–"; that is the badge's call, not the
    // picker's, and hiding the type would lose the only entry the player has.
    expect(badgeTypesForRatings({ DWZ: 0 })).toEqual(["dwz"]);
  });
});

describe("canEmbedBadge", () => {
  it("is false for an email-keyed stub — its badge route 404s", () => {
    expect(canEmbedBadge("email-deadbeef1234")).toBe(false);
  });

  it("is true for every rating-list-backed key", () => {
    expect(canEmbedBadge("fide-1503014")).toBe(true);
    expect(canEmbedBadge("dsb-10-029-1")).toBe(true);
    expect(canEmbedBadge("nat-123-45")).toBe(true);
  });

  it("is true for a vanity slug (it resolves to a real key server-side)", () => {
    expect(canEmbedBadge("magnus-carlsen")).toBe(true);
  });
});
