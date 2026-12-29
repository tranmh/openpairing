// src/lib/description/__tests__/convert-error-wrapping.test.ts
//
// convert.integration.test.ts (real Office fixtures) already covers the
// magic-byte / unsupported-extension guards, which all fail BEFORE a
// converter runs. This file mocks the four format converters to reach the
// try/catch around them — the CONVERSION_FAILED wrapping path — without
// needing real Office documents (plain unit test, per this batch's scope).
import { describe, it, expect, vi, beforeEach } from "vitest";

const converterMocks = vi.hoisted(() => ({
  docxToHtml: vi.fn(),
  odtToHtml: vi.fn(),
  pdfToHtml: vi.fn(),
  rtfToHtmlString: vi.fn(),
}));

vi.mock("../converters/docx", () => ({ docxToHtml: converterMocks.docxToHtml }));
vi.mock("../converters/odt", () => ({ odtToHtml: converterMocks.odtToHtml }));
vi.mock("../converters/pdf", () => ({ pdfToHtml: converterMocks.pdfToHtml }));
vi.mock("../converters/rtf", () => ({ rtfToHtmlString: converterMocks.rtfToHtmlString }));

import { convert, ConvertError } from "../convert";

// Minimal valid magic bytes per extension so we reach the converter call.
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const PDF_MAGIC = Buffer.from("%PDF-1.4");
const RTF_MAGIC = Buffer.from("{\\rtf1");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("convert() — CONVERSION_FAILED wrapping", () => {
  it("wraps a plain Error thrown by the docx converter as CONVERSION_FAILED, preserving the message", async () => {
    converterMocks.docxToHtml.mockRejectedValue(new Error("mammoth blew up"));
    await expect(convert(ZIP_MAGIC, ".docx")).rejects.toMatchObject({
      code: "CONVERSION_FAILED",
      message: "mammoth blew up",
    });
  });

  it("re-throws a ConvertError from the converter as-is (does not double-wrap)", async () => {
    const original = new ConvertError("OUTPUT_TOO_LARGE", "too big");
    converterMocks.pdfToHtml.mockRejectedValue(original);
    await expect(convert(PDF_MAGIC, ".pdf")).rejects.toBe(original);
  });

  it("falls back to a generic message when the converter throws a non-Error value", async () => {
    converterMocks.rtfToHtmlString.mockRejectedValue("a string, not an Error");
    await expect(convert(RTF_MAGIC, ".rtf")).rejects.toMatchObject({
      code: "CONVERSION_FAILED",
      message: "Conversion failed",
    });
  });

  it("sanitizes successful converter output before returning it", async () => {
    converterMocks.odtToHtml.mockResolvedValue('<p>ok</p><script>alert(1)</script>');
    const html = await convert(ZIP_MAGIC, ".odt");
    expect(html).toContain("<p>ok</p>");
    expect(html).not.toContain("script");
  });

  it("routes each supported extension to its own converter (no cross-wiring)", async () => {
    converterMocks.docxToHtml.mockResolvedValue("<p>docx</p>");
    converterMocks.odtToHtml.mockResolvedValue("<p>odt</p>");
    converterMocks.pdfToHtml.mockResolvedValue("<p>pdf</p>");
    converterMocks.rtfToHtmlString.mockResolvedValue("<p>rtf</p>");

    expect(await convert(ZIP_MAGIC, ".docx")).toBe("<p>docx</p>");
    expect(await convert(ZIP_MAGIC, ".odt")).toBe("<p>odt</p>");
    expect(await convert(PDF_MAGIC, ".pdf")).toBe("<p>pdf</p>");
    expect(await convert(RTF_MAGIC, ".rtf")).toBe("<p>rtf</p>");

    expect(converterMocks.docxToHtml).toHaveBeenCalledTimes(1);
    expect(converterMocks.odtToHtml).toHaveBeenCalledTimes(1);
    expect(converterMocks.pdfToHtml).toHaveBeenCalledTimes(1);
    expect(converterMocks.rtfToHtmlString).toHaveBeenCalledTimes(1);
  });
});
