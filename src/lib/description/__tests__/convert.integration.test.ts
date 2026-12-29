import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { convert, ConvertError } from "../convert";

const FIXTURE_DIR = path.join(__dirname, "..", "__fixtures__");

function read(name: string) {
  return readFileSync(path.join(FIXTURE_DIR, name));
}

// All four fixtures were generated from the same source HTML containing the
// title "Bayerische Meisterschaft 2026", a 9-rounds welcome paragraph, two
// schedule items, a prize fund mention of "10,000 EUR", and a contact note.

describe("convert() — .docx via mammoth", () => {
  it("preserves headings and list structure", async () => {
    const html = await convert(read("sample.docx"), ".docx");
    expect(html).toMatch(/Bayerische Meisterschaft 2026/);
    expect(html).toMatch(/<h\d>/);
    expect(html).toMatch(/<(ul|ol)>[\s\S]*<li>/);
    expect(html).toMatch(/Round 1/);
  });

  it("preserves bold via <strong> or <b>", async () => {
    const html = await convert(read("sample.docx"), ".docx");
    expect(html).toMatch(/<(strong|b)>[^<]*Bavarian Open[^<]*<\/(strong|b)>/);
  });

  it("strips images entirely", async () => {
    const html = await convert(read("sample.docx"), ".docx");
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toMatch(/data:image/i);
  });
});

describe("convert() — .odt via officeparser", () => {
  it("returns paragraphs that contain the source content", async () => {
    const html = await convert(read("sample.odt"), ".odt");
    expect(html).toMatch(/Bayerische Meisterschaft 2026/);
    expect(html).toMatch(/9 rounds/);
    expect(html).toMatch(/<p>/);
  });

  it("contains no images", async () => {
    const html = await convert(read("sample.odt"), ".odt");
    expect(html).not.toMatch(/<img/i);
  });
});

describe("convert() — .pdf via officeparser", () => {
  it("returns paragraphs containing the source text", async () => {
    const html = await convert(read("sample.pdf"), ".pdf");
    expect(html).toMatch(/Bayerische Meisterschaft 2026/);
    expect(html).toMatch(/Round 1/);
    expect(html).toMatch(/<p>/);
  });

  it("contains no images", async () => {
    const html = await convert(read("sample.pdf"), ".pdf");
    expect(html).not.toMatch(/<img/i);
  });
});

describe("convert() — .rtf via @iarna/rtf-to-html", () => {
  it("returns content with the source text", async () => {
    const html = await convert(read("sample.rtf"), ".rtf");
    expect(html).toMatch(/Bayerische Meisterschaft 2026/);
    expect(html).toMatch(/Round 1/);
  });

  it("contains no images", async () => {
    const html = await convert(read("sample.rtf"), ".rtf");
    expect(html).not.toMatch(/<img/i);
  });
});

describe("convert() — error cases", () => {
  it("rejects unknown extensions", async () => {
    await expect(convert(Buffer.from("plain"), ".xyz")).rejects.toBeInstanceOf(
      ConvertError,
    );
  });

  it("rejects legacy .doc with helpful code", async () => {
    await expect(convert(Buffer.from("\xd0\xcf\x11\xe0"), ".doc"))
      .rejects.toMatchObject({ code: "UNSUPPORTED_FORMAT" });
  });

  it("rejects content that does not match its extension (magic-byte check)", async () => {
    // .docx must start with PK (zip)
    await expect(convert(Buffer.from("not a zip"), ".docx")).rejects.toMatchObject(
      { code: "UNSUPPORTED_FORMAT" },
    );
    // .pdf must start with %PDF
    await expect(convert(Buffer.from("not a pdf"), ".pdf")).rejects.toMatchObject(
      { code: "UNSUPPORTED_FORMAT" },
    );
    // .rtf must start with {\rtf
    await expect(convert(Buffer.from("not rtf"), ".rtf")).rejects.toMatchObject(
      { code: "UNSUPPORTED_FORMAT" },
    );
  });
});

describe("convert() — output is sanitized", () => {
  it("does not contain script tags or event handlers", async () => {
    const html = await convert(read("sample.docx"), ".docx");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/on\w+\s*=/i);
  });
});
