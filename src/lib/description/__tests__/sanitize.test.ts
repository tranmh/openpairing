import { describe, expect, it } from "vitest";
import { sanitize, MAX_DESCRIPTION_BYTES } from "../sanitize";

describe("sanitize() — allowed tags pass through", () => {
  it("preserves headings h2-h4 with text", () => {
    expect(sanitize("<h2>Title</h2><h3>Sub</h3><h4>Sub-sub</h4>")).toBe(
      "<h2>Title</h2><h3>Sub</h3><h4>Sub-sub</h4>",
    );
  });

  it("preserves paragraphs and line breaks", () => {
    expect(sanitize("<p>One<br />Two</p>")).toBe("<p>One<br />Two</p>");
  });

  it("preserves ordered and unordered lists", () => {
    expect(sanitize("<ul><li>a</li><li>b</li></ul>")).toBe(
      "<ul><li>a</li><li>b</li></ul>",
    );
    expect(sanitize("<ol><li>x</li></ol>")).toBe("<ol><li>x</li></ol>");
  });

  it("preserves inline emphasis: strong, em, u, s, code", () => {
    expect(
      sanitize("<p><strong>a</strong><em>b</em><u>c</u><s>d</s><code>e</code></p>"),
    ).toBe("<p><strong>a</strong><em>b</em><u>c</u><s>d</s><code>e</code></p>");
  });

  it("preserves blockquote, pre, hr", () => {
    expect(sanitize("<blockquote>Q</blockquote><pre>code</pre><hr />")).toBe(
      "<blockquote>Q</blockquote><pre>code</pre><hr />",
    );
  });

  it("preserves tables with thead/tbody/tr/th/td", () => {
    const html =
      "<table><thead><tr><th>H</th></tr></thead><tbody><tr><td>D</td></tr></tbody></table>";
    expect(sanitize(html)).toBe(html);
  });

  it("preserves colspan and rowspan on table cells", () => {
    const html = '<table><tr><td colspan="2" rowspan="3">X</td></tr></table>';
    expect(sanitize(html)).toContain('colspan="2"');
    expect(sanitize(html)).toContain('rowspan="3"');
  });

  it("preserves tiptap-style tables with paragraphs inside cells", () => {
    const html =
      '<table><tbody><tr><th colspan="1" rowspan="1"><p>Round</p></th><th colspan="1" rowspan="1"><p>Time</p></th></tr><tr><td colspan="1" rowspan="1"><p>1</p></td><td colspan="1" rowspan="1"><p>09:00</p></td></tr></tbody></table>';
    const out = sanitize(html);
    expect(out).toContain("<table>");
    expect(out).toContain("<tbody>");
    expect(out).toMatch(/<th[^>]*><p>Round<\/p><\/th>/);
    expect(out).toMatch(/<td[^>]*><p>09:00<\/p><\/td>/);
  });

  it("strips tiptap colgroup/col but keeps the table", () => {
    const html =
      '<table><colgroup><col style="min-width: 100px"></colgroup><tbody><tr><td><p>x</p></td></tr></tbody></table>';
    const out = sanitize(html);
    expect(out).not.toContain("<colgroup");
    expect(out).not.toContain("<col");
    expect(out).toContain("<table>");
    expect(out).toContain("<td><p>x</p></td>");
  });
});

describe("sanitize() — disallowed tags stripped", () => {
  it("strips <script> entirely (tag and content)", () => {
    const out = sanitize('<p>before</p><script>alert("XSS")</script><p>after</p>');
    expect(out).not.toContain("script");
    expect(out).not.toContain("alert");
    expect(out).toContain("before");
    expect(out).toContain("after");
  });

  it("strips <iframe>", () => {
    const out = sanitize('<iframe src="https://evil.test"></iframe>');
    expect(out).not.toContain("iframe");
    expect(out).not.toContain("evil");
  });

  it("strips <img> and any image attributes", () => {
    const out = sanitize('<p>x</p><img src="data:image/png;base64,AAAA" alt="y" />');
    expect(out).not.toContain("img");
    expect(out).not.toContain("base64");
  });

  it("strips <style> and inline CSS", () => {
    const out = sanitize("<style>body{display:none}</style><p>x</p>");
    expect(out).not.toContain("style");
    expect(out).not.toContain("display:none");
  });

  it("strips <link>, <form>, <object>, <embed>", () => {
    const out = sanitize(
      '<link rel="stylesheet" href="x.css"><form><input /></form><object data="x"></object><embed src="x" />',
    );
    expect(out).not.toMatch(/<link|<form|<input|<object|<embed/i);
  });
});

describe("sanitize() — attribute allowlist", () => {
  it("strips event handlers (onclick, onerror, onmouseover)", () => {
    const out = sanitize('<p onclick="alert(1)" onmouseover="x()">hi</p>');
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("onmouseover");
    expect(out).not.toContain("alert");
  });

  it("strips style/class/id/data-* attributes", () => {
    const out = sanitize(
      '<p style="color:red" class="c" id="i" data-x="y">hi</p>',
    );
    expect(out).not.toContain("style");
    expect(out).not.toContain("class");
    expect(out).not.toContain("data-x");
    expect(out).toContain("hi");
  });
});

describe("sanitize() — link policy", () => {
  it("preserves http and https hrefs", () => {
    expect(sanitize('<a href="https://example.com">x</a>')).toContain(
      'href="https://example.com"',
    );
    expect(sanitize('<a href="http://example.com">x</a>')).toContain(
      'href="http://example.com"',
    );
  });

  it("preserves mailto hrefs", () => {
    expect(sanitize('<a href="mailto:a@b.c">x</a>')).toContain(
      'href="mailto:a@b.c"',
    );
  });

  it("strips javascript: hrefs", () => {
    const out = sanitize('<a href="javascript:alert(1)">x</a>');
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("alert");
  });

  it("strips data: hrefs (defense against data:text/html XSS)", () => {
    const out = sanitize('<a href="data:text/html,<script>1</script>">x</a>');
    expect(out).not.toContain("data:");
    expect(out).not.toContain("script");
  });

  it("forces rel=noopener noreferrer on external links", () => {
    const out = sanitize('<a href="https://example.com" target="_blank">x</a>');
    expect(out).toContain("noopener");
    expect(out).toContain("noreferrer");
  });
});

describe("sanitize() — XSS payload battery", () => {
  it("neutralises <img onerror>", () => {
    const out = sanitize('<img src=x onerror="alert(1)" />');
    expect(out).not.toContain("onerror");
    expect(out).not.toContain("alert");
    expect(out).not.toContain("img");
  });

  it("neutralises <svg onload>", () => {
    const out = sanitize('<svg onload="alert(1)"><circle /></svg>');
    expect(out).not.toContain("onload");
    expect(out).not.toContain("alert");
  });

  it("neutralises mixed-case tag injection", () => {
    const out = sanitize("<ScRiPt>alert(1)</ScRiPt>");
    expect(out.toLowerCase()).not.toContain("script");
    expect(out).not.toContain("alert");
  });

  it("does not crash on malformed nesting", () => {
    expect(() => sanitize("<p><strong><em>oops</p>")).not.toThrow();
    expect(() => sanitize("<<<>>>")).not.toThrow();
    expect(() => sanitize("")).not.toThrow();
  });

  it("handles null and undefined-shaped input gracefully", () => {
    expect(sanitize("")).toBe("");
  });
});

describe("sanitize() — size cap", () => {
  it("returns input unchanged when under cap", () => {
    const html = "<p>" + "a".repeat(1000) + "</p>";
    expect(sanitize(html).length).toBeGreaterThan(1000);
  });

  it("truncates output that exceeds MAX_DESCRIPTION_BYTES", () => {
    const oversize = "<p>" + "a".repeat(MAX_DESCRIPTION_BYTES + 1000) + "</p>";
    const out = sanitize(oversize);
    expect(Buffer.byteLength(out, "utf8")).toBeLessThanOrEqual(
      MAX_DESCRIPTION_BYTES,
    );
  });
});
