import mammoth from "mammoth";
import JSZip from "jszip";
import { assertZipWithinBudget } from "@/lib/zip-bomb-guard";

/**
 * DOCX is a ZIP. A 10 MB compressed upload (the description-upload route's
 * cap) can inflate to >10 GB on a malicious archive. We pre-load via JSZip
 * just to check the uncompressed-size budget, then hand the buffer to
 * mammoth. The wasted work (parsing ZIP twice) is negligible compared to
 * the cost of an unbounded heap allocation in mammoth.
 */
const DOCX_ZIP_GUARD = {
  // Real DOCX archives are typically < 5 MB inflated even with embedded
  // images. 50 MB is a generous margin; anything larger is a bomb.
  maxUncompressedBytes: 50 * 1024 * 1024,
  maxEntries: 256,
};

export async function docxToHtml(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  assertZipWithinBudget(zip, DOCX_ZIP_GUARD);

  const result = await mammoth.convertToHtml(
    { buffer },
    {
      // Drop images at the source — return no element so mammoth omits them.
      convertImage: mammoth.images.imgElement(async () => ({ src: "" })),
    },
  );
  // Mammoth still emits an empty <img src=""> via the imgElement contract;
  // strip those defensively.
  return result.value.replace(/<img\b[^>]*>/gi, "");
}
