import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { readdir, readFile, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";

// The route is the server-to-server ingest for scripts/elo_fetch.sh: it
// streams the uploaded zip to disk and hands the path to the existing FIDE
// sync pipeline in a background JobRun. Everything below the route boundary
// (runner, db, fide-sync) is mocked so the tests pin the HTTP contract,
// the streaming guards, and the temp-file lifecycle.

type StartJobOpts = {
  kind: string;
  trigger: string;
  triggeredById?: string;
  work: (log: (line: string) => void) => Promise<{ metadata?: unknown } | void>;
};

const mockStartJob = vi.fn(async (_opts: StartJobOpts) => ({ id: "job-1" }));
const mockGetBufferedOutput = vi.fn((_id: string) => "");
vi.mock("@/lib/jobs/runner", () => ({
  startJobInBackground: (opts: StartJobOpts) => mockStartJob(opts),
  getBufferedOutput: (id: string) => mockGetBufferedOutput(id),
}));

const mockFindUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { jobRun: { findUnique: (...args: unknown[]) => mockFindUnique(...args) } },
}));

const mockSyncFide = vi.fn(async () => ({
  playerCount: 5,
  validityPeriod: "2026-08-01",
  skipped: false,
}));
vi.mock("@/lib/rating-lists/fide-sync", () => ({
  syncFideRatingList: (...args: unknown[]) => mockSyncFide(...(args as [])),
}));

import { MAX_FIDE_UPLOAD_BYTES } from "@/lib/rating-lists/constants";
import { GET, POST } from "../route";

const SECRET = "fide-import-test-secret";
const TMP_PREFIX = "fide-upload-";

function capturedJobOpts(): StartJobOpts {
  expect(mockStartJob).toHaveBeenCalledTimes(1);
  return mockStartJob.mock.calls[0][0];
}

async function listUploads(): Promise<string[]> {
  const names = await readdir(tmpdir());
  return names.filter((n) => n.startsWith(TMP_PREFIX));
}

async function sweepUploads(): Promise<void> {
  for (const name of await listUploads()) {
    await unlink(join(tmpdir(), name)).catch(() => {});
  }
}

async function tinyZipBytes(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    "players_list_xml_foa.xml",
    '<playerslist><player><fideid>1503014</fideid><name>Carlsen, Magnus</name></player></playerslist>',
  );
  return zip.generateAsync({ type: "uint8array" });
}

function postUrl(params: Record<string, string> = {}): string {
  const url = new URL("http://localhost/api/internal/fide-import");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

type UploadBody = Uint8Array | ReadableStream<Uint8Array>;

function makePost(opts: {
  params?: Record<string, string>;
  auth?: string | null;
  body?: UploadBody;
  contentLength?: string;
}): Request {
  const headers = new Headers();
  const auth = opts.auth === undefined ? `Bearer ${SECRET}` : opts.auth;
  if (auth !== null) headers.set("authorization", auth);
  if (opts.contentLength !== undefined) headers.set("content-length", opts.contentLength);
  return new Request(postUrl(opts.params), {
    method: "POST",
    headers,
    body: (opts.body ?? undefined) as BodyInit | undefined,
    // Node requires an explicit duplex hint for streamed request bodies.
    ...(opts.body instanceof ReadableStream ? { duplex: "half" } : {}),
  } as RequestInit);
}

function makeGet(opts: { params?: Record<string, string>; auth?: string | null }): Request {
  const headers = new Headers();
  const auth = opts.auth === undefined ? `Bearer ${SECRET}` : opts.auth;
  if (auth !== null) headers.set("authorization", auth);
  return new Request(postUrl(opts.params), { method: "GET", headers });
}

beforeEach(async () => {
  vi.clearAllMocks();
  mockStartJob.mockResolvedValue({ id: "job-1" });
  mockGetBufferedOutput.mockReturnValue("");
  mockSyncFide.mockResolvedValue({
    playerCount: 5,
    validityPeriod: "2026-08-01",
    skipped: false,
  });
  process.env.FIDE_IMPORT_SECRET = SECRET;
  await sweepUploads();
});

afterEach(async () => {
  await sweepUploads();
});

describe("POST /api/internal/fide-import — authorization", () => {
  test("401 without an authorization header", async () => {
    const res = await POST(makePost({ params: { type: "FIDE_BLITZ" }, auth: null }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
    expect(mockStartJob).not.toHaveBeenCalled();
  });

  test("401 with a wrong bearer token", async () => {
    const res = await POST(
      makePost({ params: { type: "FIDE_BLITZ" }, auth: "Bearer nope" }),
    );
    expect(res.status).toBe(401);
    expect(mockStartJob).not.toHaveBeenCalled();
  });

  test("401 when FIDE_IMPORT_SECRET is unset (fail-closed)", async () => {
    delete process.env.FIDE_IMPORT_SECRET;
    const res = await POST(
      makePost({ params: { type: "FIDE_BLITZ" }, auth: "Bearer anything" }),
    );
    expect(res.status).toBe(401);
    expect(mockStartJob).not.toHaveBeenCalled();
  });
});

describe("POST /api/internal/fide-import — request validation", () => {
  test("400 when the type param is missing", async () => {
    const res = await POST(makePost({ body: await tinyZipBytes() }));
    expect(res.status).toBe(400);
    expect(mockStartJob).not.toHaveBeenCalled();
    expect(await listUploads()).toEqual([]);
  });

  test("400 when the type param is not a FIDE list type", async () => {
    const res = await POST(
      makePost({ params: { type: "DWZ" }, body: await tinyZipBytes() }),
    );
    expect(res.status).toBe(400);
    expect(mockStartJob).not.toHaveBeenCalled();
  });

  test("400 when there is no body at all", async () => {
    const res = await POST(makePost({ params: { type: "FIDE_RAPID" } }));
    expect(res.status).toBe(400);
    expect(mockStartJob).not.toHaveBeenCalled();
    expect(await listUploads()).toEqual([]);
  });

  test("400 when the body streams zero bytes", async () => {
    const empty = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close();
      },
    });
    const res = await POST(makePost({ params: { type: "FIDE_RAPID" }, body: empty }));
    expect(res.status).toBe(400);
    expect(mockStartJob).not.toHaveBeenCalled();
    expect(await listUploads()).toEqual([]);
  });

  test("400 when the body is not a ZIP archive, and the temp file is removed", async () => {
    const res = await POST(
      makePost({
        params: { type: "FIDE_STANDARD" },
        body: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/ZIP/i);
    expect(mockStartJob).not.toHaveBeenCalled();
    expect(await listUploads()).toEqual([]);
  });

  test("400 for a single-byte body (cannot carry the PK magic)", async () => {
    const res = await POST(
      makePost({ params: { type: "FIDE_STANDARD" }, body: new Uint8Array([0x50]) }),
    );
    expect(res.status).toBe(400);
    expect(mockStartJob).not.toHaveBeenCalled();
    expect(await listUploads()).toEqual([]);
  });
});

describe("POST /api/internal/fide-import — size cap", () => {
  test("413 from the Content-Length header without consuming the body", async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array([0x50, 0x4b, 3, 4]));
        controller.close();
      },
    });
    const req = makePost({
      params: { type: "FIDE_BLITZ" },
      body,
      contentLength: String(MAX_FIDE_UPLOAD_BYTES + 1),
    });
    const res = await POST(req);
    expect(res.status).toBe(413);
    // undici drains the source stream into the Request on its own, so
    // `bodyUsed` (not the stream's pull) is the observable proof that the
    // route rejected the upload before reading a byte of it.
    expect(req.bodyUsed).toBe(false);
    expect(mockStartJob).not.toHaveBeenCalled();
    expect(await listUploads()).toEqual([]);
  });

  test("413 mid-stream when Content-Length is absent, and the temp file is removed", async () => {
    const chunkSize = 4 * 1024 * 1024;
    const chunk = new Uint8Array(chunkSize);
    chunk[0] = 0x50;
    chunk[1] = 0x4b;
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > MAX_FIDE_UPLOAD_BYTES + chunkSize) {
          controller.close();
          return;
        }
        sent += chunkSize;
        controller.enqueue(chunk);
      },
    });
    const req = makePost({ params: { type: "FIDE_BLITZ" }, body });
    expect(req.headers.get("content-length")).toBeNull();

    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(mockStartJob).not.toHaveBeenCalled();
    expect(await listUploads()).toEqual([]);
  });
});

describe("POST /api/internal/fide-import — truncation guard", () => {
  // Regression: Next 16's proxy buffers request bodies capped at
  // proxyClientMaxBodySize (default 10 MB) and silently truncates the rest,
  // so the route saw a clean-EOF 10 MB prefix of a 14 MB zip (2026-08-04 prod
  // incident). The matcher now excludes /api/internal/, and this guard
  // rejects any body whose streamed size disagrees with Content-Length.
  test("400 when fewer bytes arrive than Content-Length declares, and the temp file is removed", async () => {
    const zip = await tinyZipBytes();
    const res = await POST(
      makePost({
        params: { type: "FIDE_STANDARD" },
        body: zip,
        contentLength: String(zip.length + 1000),
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/truncat/i);
    expect(body.error).toContain(String(zip.length));
    expect(body.error).toContain(String(zip.length + 1000));
    expect(mockStartJob).not.toHaveBeenCalled();
    expect(await listUploads()).toEqual([]);
  });

  test("400 when more bytes arrive than Content-Length declares", async () => {
    const zip = await tinyZipBytes();
    const res = await POST(
      makePost({
        params: { type: "FIDE_STANDARD" },
        body: zip,
        contentLength: "4",
      }),
    );
    expect(res.status).toBe(400);
    expect(mockStartJob).not.toHaveBeenCalled();
    expect(await listUploads()).toEqual([]);
  });

  test("202 when Content-Length matches the streamed bytes exactly", async () => {
    const zip = await tinyZipBytes();
    const res = await POST(
      makePost({
        params: { type: "FIDE_BLITZ" },
        body: zip,
        contentLength: String(zip.length),
      }),
    );
    expect(res.status).toBe(202);
    const body = (await res.json()) as { bytes: number };
    expect(body.bytes).toBe(zip.length);
  });
});

describe("POST /api/internal/fide-import — happy path", () => {
  test("202 with the job id, spools the body to disk and starts a FIDE_SYNC job", async () => {
    const zip = await tinyZipBytes();
    const res = await POST(makePost({ params: { type: "FIDE_BLITZ" }, body: zip }));

    expect(res.status).toBe(202);
    await expect(res.json()).resolves.toEqual({
      id: "job-1",
      type: "FIDE_BLITZ",
      bytes: zip.byteLength,
      force: false,
    });

    const uploads = await listUploads();
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toContain("FIDE_BLITZ");
    const written = await readFile(join(tmpdir(), uploads[0]));
    expect(written.byteLength).toBe(zip.byteLength);
    expect(Buffer.compare(written, Buffer.from(zip))).toBe(0);

    const opts = capturedJobOpts();
    expect(opts.kind).toBe("FIDE_SYNC");
    expect(opts.trigger).toBe("MANUAL");
    expect(opts.triggeredById).toBeUndefined();
  });

  test("the background work hands the temp file to syncFideRatingList and reports upload metadata", async () => {
    const zip = await tinyZipBytes();
    await POST(makePost({ params: { type: "FIDE_RAPID" }, body: zip }));

    const uploads = await listUploads();
    expect(uploads).toHaveLength(1);
    const path = join(tmpdir(), uploads[0]);

    const log = vi.fn();
    const result = await capturedJobOpts().work(log);

    expect(mockSyncFide).toHaveBeenCalledTimes(1);
    expect(mockSyncFide).toHaveBeenCalledWith("FIDE_RAPID", log, false, {
      kind: "file",
      path,
      cleanup: true,
    });
    expect(result).toEqual({
      metadata: {
        fideListType: "FIDE_RAPID",
        source: "upload",
        playerCount: 5,
        validityPeriod: "2026-08-01",
        skipped: false,
      },
    });
    expect(log.mock.calls.flat().join("\n")).toContain(
      `Received ${zip.byteLength} bytes for FIDE_RAPID`,
    );
  });

  test("force=1 threads force through to the sync", async () => {
    const zip = await tinyZipBytes();
    const res = await POST(
      makePost({ params: { type: "FIDE_STANDARD", force: "1" }, body: zip }),
    );
    expect(res.status).toBe(202);
    expect((await res.json()).force).toBe(true);

    await capturedJobOpts().work(vi.fn());
    expect(mockSyncFide).toHaveBeenCalledWith(
      "FIDE_STANDARD",
      expect.any(Function),
      true,
      expect.objectContaining({ kind: "file", cleanup: true }),
    );
  });
});

describe("POST /api/internal/fide-import — stale temp sweep", () => {
  test("unlinks orphaned uploads older than 6h and keeps fresh ones", async () => {
    const stale = join(tmpdir(), "fide-upload-old.zip");
    const fresh = join(tmpdir(), "fide-upload-fresh.zip");
    await writeFile(stale, "stale");
    await writeFile(fresh, "fresh");
    const sevenHoursAgo = new Date(Date.now() - 7 * 60 * 60 * 1000);
    await utimes(stale, sevenHoursAgo, sevenHoursAgo);

    const res = await POST(
      makePost({ params: { type: "FIDE_BLITZ" }, body: await tinyZipBytes() }),
    );
    expect(res.status).toBe(202);

    const uploads = await listUploads();
    expect(uploads).not.toContain("fide-upload-old.zip");
    expect(uploads).toContain("fide-upload-fresh.zip");
  });
});

describe("GET /api/internal/fide-import", () => {
  test("400 when the id param is missing", async () => {
    const res = await GET(makeGet({}));
    expect(res.status).toBe(400);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  test("401 without a valid bearer token", async () => {
    const res = await GET(makeGet({ params: { id: "job-1" }, auth: "Bearer nope" }));
    expect(res.status).toBe(401);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  test("404 for an unknown job id", async () => {
    mockFindUnique.mockResolvedValue(null);
    const res = await GET(makeGet({ params: { id: "missing" } }));
    expect(res.status).toBe(404);
  });

  test("404 for a job run that is not a FIDE_SYNC (no arbitrary log reads)", async () => {
    mockFindUnique.mockResolvedValue({
      id: "job-9",
      kind: "DB_BACKUP",
      status: "SUCCESS",
      startedAt: new Date("2026-08-04T10:00:00Z"),
      finishedAt: new Date("2026-08-04T10:05:00Z"),
      output: "secret backup log",
      error: null,
      metadata: null,
    });
    const res = await GET(makeGet({ params: { id: "job-9" } }));
    expect(res.status).toBe(404);
    expect(JSON.stringify(await res.json())).not.toContain("secret backup log");
  });

  test("prefers the live buffer over the debounced DB column while RUNNING", async () => {
    mockFindUnique.mockResolvedValue({
      id: "job-1",
      kind: "FIDE_SYNC",
      status: "RUNNING",
      startedAt: new Date("2026-08-04T10:00:00Z"),
      finishedAt: null,
      output: "stale db line\n",
      error: null,
      metadata: null,
    });
    mockGetBufferedOutput.mockReturnValue("stale db line\nfresher live line\n");

    const res = await GET(makeGet({ params: { id: "job-1" } }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { output: string; status: string };
    expect(mockGetBufferedOutput).toHaveBeenCalledWith("job-1");
    expect(body.status).toBe("RUNNING");
    expect(body.output).toContain("fresher live line");
  });

  test("does not consult the live buffer for terminal runs", async () => {
    mockFindUnique.mockResolvedValue({
      id: "job-1",
      kind: "FIDE_SYNC",
      status: "SUCCESS",
      startedAt: new Date("2026-08-04T10:00:00Z"),
      finishedAt: new Date("2026-08-04T10:30:00Z"),
      output: "done\n",
      error: null,
      metadata: { fideListType: "FIDE_BLITZ", source: "upload", playerCount: 5 },
    });

    const res = await GET(makeGet({ params: { id: "job-1" } }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      id: string;
      kind: string;
      status: string;
      metadata: { source: string };
      error: string | null;
      output: string;
      outputTruncated: boolean;
    };
    expect(mockGetBufferedOutput).not.toHaveBeenCalled();
    expect(body.id).toBe("job-1");
    expect(body.kind).toBe("FIDE_SYNC");
    expect(body.status).toBe("SUCCESS");
    expect(body.metadata.source).toBe("upload");
    expect(body.error).toBeNull();
    expect(body.output).toBe("done\n");
    expect(body.outputTruncated).toBe(false);
  });

  test("surfaces the failure message of a FAILED run", async () => {
    mockFindUnique.mockResolvedValue({
      id: "job-1",
      kind: "FIDE_SYNC",
      status: "FAILED",
      startedAt: new Date("2026-08-04T10:00:00Z"),
      finishedAt: new Date("2026-08-04T10:01:00Z"),
      output: "boom\n",
      error: "Parsed 0 entries",
      metadata: null,
    });
    const res = await GET(makeGet({ params: { id: "job-1" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).error).toBe("Parsed 0 entries");
  });

  test("tail-caps output larger than 16 KB and flags the truncation", async () => {
    const head = "x".repeat(20_000);
    const tail = "TAIL-MARKER\n";
    mockFindUnique.mockResolvedValue({
      id: "job-1",
      kind: "FIDE_SYNC",
      status: "SUCCESS",
      startedAt: new Date("2026-08-04T10:00:00Z"),
      finishedAt: new Date("2026-08-04T10:30:00Z"),
      output: head + tail,
      error: null,
      metadata: null,
    });

    const res = await GET(makeGet({ params: { id: "job-1" } }));
    const body = (await res.json()) as { output: string; outputTruncated: boolean };
    expect(body.outputTruncated).toBe(true);
    expect(body.output.length).toBe(16 * 1024);
    expect(body.output.endsWith(tail)).toBe(true);
    expect(body.output).not.toContain(head);
  });
});
