/**
 * The requests of the "Update from SWT" dialog (swt-overwrite-api.ts): a
 * multipart POST of the binary file to the tournament's swt-import, with
 * `?preview=1` for the report and `?ack=` for the confirmations.
 */
import { describe, expect, it, vi } from "vitest";
import { applySwtOverwrite, previewSwtOverwrite, swtOverwriteUrl } from "../swt-overwrite-api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const BINARY = new Uint8Array([0x00, 0xff, 0xfe, 0x80]);
const swtFile = () => new File([BINARY], "Turnier.SWT", { type: "application/octet-stream" });

describe("swtOverwriteUrl", () => {
  it("builds the preview and the acknowledgement query", () => {
    expect(swtOverwriteUrl("t 1")).toBe("/api/tournaments/t%201/swt-import");
    expect(swtOverwriteUrl("t1", { preview: true })).toBe("/api/tournaments/t1/swt-import?preview=1");
    expect(swtOverwriteUrl("t1", { acks: ["SWT_OVERWRITE", "SWT_OVERWRITE_FILE_BEHIND"] })).toBe(
      "/api/tournaments/t1/swt-import?ack=SWT_OVERWRITE%2CSWT_OVERWRITE_FILE_BEHIND",
    );
    expect(swtOverwriteUrl("t1", { acks: [] })).toBe("/api/tournaments/t1/swt-import");
  });
});

describe("previewSwtOverwrite / applySwtOverwrite", () => {
  it("POSTs the binary file itself (never its text) to the preview", async () => {
    const fetchImpl = vi.fn(async () => json({ preview: true, unchanged: true, report: {}, confirmations: [], warnings: [] }));
    const res = await previewSwtOverwrite("t1", swtFile(), fetchImpl);
    expect(res.ok).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/tournaments/t1/swt-import?preview=1");
    expect(init.method).toBe("POST");
    const sent = (init.body as FormData).get("file") as File;
    expect(new Uint8Array(await sent.arrayBuffer())).toEqual(BINARY);
  });

  it("sends the acknowledgements and returns the explained error body", async () => {
    const body = { error: "x", code: "SWT_OVERWRITE_AMBIGUOUS", block: { code: "SWT_OVERWRITE_AMBIGUOUS" }, rows: ["a"] };
    const fetchImpl = vi.fn(async () => json(body, 409));
    const res = await applySwtOverwrite("t1", swtFile(), ["SWT_OVERWRITE"], fetchImpl);
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toBe("/api/tournaments/t1/swt-import?ack=SWT_OVERWRITE");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.body).toMatchObject({ rows: ["a"] });
  });
});
