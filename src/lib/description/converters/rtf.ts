import { parseOffice } from "officeparser";
import { textToParagraphs } from "./text";

export async function rtfToHtmlString(buffer: Buffer): Promise<string> {
  // Pin the format: officeparser otherwise sniffs magic bytes, so a PDF
  // renamed to .rtf would be routed to pdf.js. No CDN fallbacks either.
  const ast = await parseOffice(buffer, { fileType: "rtf", allowRemoteAssets: false });
  return textToParagraphs((await ast.to("text")).value);
}
