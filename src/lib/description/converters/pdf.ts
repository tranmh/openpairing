import { extractText, getDocumentProxy } from "unpdf";
import { textToParagraphs } from "./text";

// A real description PDF should be a handful of pages. 100 is a generous
// cap that rejects obvious DoS payloads (a 10 MB upload of a 10 000-page
// PDF would otherwise blow the parsing-time budget without ever reaching
// the next file-size check).
const MAX_PDF_PAGES = 100;
// Wall-clock cap on the parse. unpdf has had CVEs around malformed
// cross-reference loops; without a timeout the Node event loop blocks for
// minutes on a single request.
const PDF_PARSE_TIMEOUT_MS = 10_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} exceeded ${ms} ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (err) => {
        clearTimeout(t);
        reject(err);
      },
    );
  });
}

export async function pdfToHtml(buffer: Buffer): Promise<string> {
  const pdf = await withTimeout(
    getDocumentProxy(new Uint8Array(buffer)),
    PDF_PARSE_TIMEOUT_MS,
    "PDF document load",
  );

  // unpdf's PDFDocumentProxy exposes numPages — verify before extracting.
  const pageCount = (pdf as unknown as { numPages?: number }).numPages ?? 0;
  if (pageCount > MAX_PDF_PAGES) {
    throw new Error(
      `PDF has ${pageCount} pages — refusing to parse (limit ${MAX_PDF_PAGES})`,
    );
  }

  const result = await withTimeout(
    extractText(pdf, { mergePages: false }),
    PDF_PARSE_TIMEOUT_MS,
    "PDF text extraction",
  );
  const pages = Array.isArray(result.text) ? result.text : [result.text];
  // Join pages with a paragraph separator so textToParagraphs can split.
  const text = pages.filter((p) => p && p.trim()).join("\n\n");
  return textToParagraphs(text);
}
