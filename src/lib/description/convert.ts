import { sanitize } from "./sanitize";
import { docxToHtml } from "./converters/docx";
import { odtToHtml } from "./converters/odt";
import { pdfToHtml } from "./converters/pdf";
import { rtfToHtmlString } from "./converters/rtf";

export type ConvertCode =
  | "UNSUPPORTED_FORMAT"
  | "CONVERSION_FAILED"
  | "OUTPUT_TOO_LARGE";

export class ConvertError extends Error {
  constructor(
    public readonly code: ConvertCode,
    message: string,
  ) {
    super(message);
    this.name = "ConvertError";
  }
}

export const SUPPORTED_EXTENSIONS = [".docx", ".odt", ".pdf", ".rtf"] as const;
export type SupportedExtension = (typeof SUPPORTED_EXTENSIONS)[number];

function isZip(buf: Buffer): boolean {
  return buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b; // "PK"
}
function isPdf(buf: Buffer): boolean {
  return buf.length >= 4 && buf.toString("ascii", 0, 4) === "%PDF";
}
function isRtf(buf: Buffer): boolean {
  return buf.length >= 5 && buf.toString("ascii", 0, 5) === "{\\rtf";
}

function checkMagic(buf: Buffer, ext: string): void {
  switch (ext) {
    case ".docx":
    case ".odt":
      if (!isZip(buf)) {
        throw new ConvertError(
          "UNSUPPORTED_FORMAT",
          `${ext} files must be a valid zip-based document`,
        );
      }
      return;
    case ".pdf":
      if (!isPdf(buf)) {
        throw new ConvertError(
          "UNSUPPORTED_FORMAT",
          "PDF file does not start with %PDF",
        );
      }
      return;
    case ".rtf":
      if (!isRtf(buf)) {
        throw new ConvertError(
          "UNSUPPORTED_FORMAT",
          "RTF file does not start with {\\rtf",
        );
      }
      return;
  }
}

export async function convert(buffer: Buffer, ext: string): Promise<string> {
  const lower = ext.toLowerCase();
  if (lower === ".doc") {
    throw new ConvertError(
      "UNSUPPORTED_FORMAT",
      "Legacy .doc files are not supported — please save as .docx",
    );
  }
  if (!SUPPORTED_EXTENSIONS.includes(lower as SupportedExtension)) {
    throw new ConvertError(
      "UNSUPPORTED_FORMAT",
      `Unsupported extension: ${ext}`,
    );
  }
  checkMagic(buffer, lower);

  let html: string;
  try {
    switch (lower as SupportedExtension) {
      case ".docx":
        html = await docxToHtml(buffer);
        break;
      case ".odt":
        html = await odtToHtml(buffer);
        break;
      case ".pdf":
        html = await pdfToHtml(buffer);
        break;
      case ".rtf":
        html = await rtfToHtmlString(buffer);
        break;
    }
  } catch (err) {
    if (err instanceof ConvertError) throw err;
    throw new ConvertError(
      "CONVERSION_FAILED",
      err instanceof Error ? err.message : "Conversion failed",
    );
  }
  return sanitize(html);
}
