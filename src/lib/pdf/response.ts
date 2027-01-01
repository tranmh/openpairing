import { NextResponse } from "next/server";

/** A PDF for the browser to show or save; personal, so nobody keeps a copy on the way. */
export const pdfResponse = (bytes: Uint8Array<ArrayBuffer>, name: string) =>
  new NextResponse(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name.normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/-+/g, "-")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
