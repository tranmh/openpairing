// src/lib/description/__tests__/text.test.ts
//
// textToParagraphs (converters/text.ts) is the shared plain-text-to-HTML
// paragraph splitter used by the odt/pdf/rtf converters. It had zero direct
// unit tests — only indirect exercise via convert.integration.test.ts's real
// Office fixtures, which never probe its escaping/splitting edge cases in
// isolation (empty input, single-newline vs. paragraph-break, HTML-special
// characters in the source text).
import { describe, it, expect } from "vitest";
import { textToParagraphs } from "../converters/text";

describe("textToParagraphs", () => {
  it("returns an empty string for empty input", () => {
    expect(textToParagraphs("")).toBe("");
  });

  it("wraps a single line in one <p>", () => {
    expect(textToParagraphs("Hello world")).toBe("<p>Hello world</p>");
  });

  it("splits on a blank line (double newline) into separate paragraphs", () => {
    expect(textToParagraphs("First\n\nSecond")).toBe("<p>First</p><p>Second</p>");
  });

  it("joins a single newline WITHIN a paragraph with <br />, not a paragraph break", () => {
    expect(textToParagraphs("Line one\nLine two")).toBe(
      "<p>Line one<br />Line two</p>",
    );
  });

  it("collapses 3+ consecutive newlines to a single paragraph break (no empty paragraphs)", () => {
    expect(textToParagraphs("First\n\n\n\nSecond")).toBe("<p>First</p><p>Second</p>");
  });

  it("normalizes CRLF line endings before splitting", () => {
    expect(textToParagraphs("First\r\n\r\nSecond")).toBe("<p>First</p><p>Second</p>");
    expect(textToParagraphs("Line one\r\nLine two")).toBe(
      "<p>Line one<br />Line two</p>",
    );
  });

  it("trims leading/trailing whitespace from each block and drops whitespace-only blocks", () => {
    expect(textToParagraphs("  First  \n\n   \n\n  Second  ")).toBe(
      "<p>First</p><p>Second</p>",
    );
  });

  it("escapes HTML-special characters so untrusted document text can't inject markup", () => {
    expect(textToParagraphs('Tom & Jerry <script>alert("x")</script>')).toBe(
      "<p>Tom &amp; Jerry &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>",
    );
  });

  it("escapes special characters independently on each line of a multi-line paragraph", () => {
    expect(textToParagraphs("A < B\nC > D")).toBe(
      "<p>A &lt; B<br />C &gt; D</p>",
    );
  });
});
