import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  downloadHref,
  downloadsInOrder,
  formatDownloadDate,
  formatDownloadSize,
  needsSmartScreenHint,
  parseDownloadManifest,
  runningOfflineVersion,
} from "../manifest";
import { sampleManifest } from "./fixtures";

describe("parseDownloadManifest", () => {
  it("accepts the manifest the release script writes, as an object and as JSON text", () => {
    const m = sampleManifest();
    expect(parseDownloadManifest(m)).toEqual(m);
    expect(parseDownloadManifest(JSON.stringify(m))).toEqual(m);
  });

  it.each([
    ["not JSON", "{oops"],
    ["empty text", ""],
    ["null", null],
    ["an array", []],
    ["another schema version", { ...sampleManifest(), schema: 2 }],
    ["no files", { ...sampleManifest(), files: [] }],
    ["a file name with a path", sampleManifest({ files: [{ ...sampleManifest().files[0], name: "../etc/passwd" }] })],
    ["a hidden file name", sampleManifest({ files: [{ ...sampleManifest().files[0], name: ".env" }] })],
    ["an upper-case / short checksum", sampleManifest({ files: [{ ...sampleManifest().files[0], sha256: "ABC" }] })],
    ["a zero size", sampleManifest({ files: [{ ...sampleManifest().files[0], size: 0 }] })],
    ["an unknown target", { ...sampleManifest(), files: [{ ...sampleManifest().files[0], target: "mac-arm64" }] }],
    ["two files for one target", sampleManifest({ files: [sampleManifest().files[0], sampleManifest().files[0]] })],
    ["a missing signed flag", { ...sampleManifest(), files: [{ ...sampleManifest().files[0], signed: undefined }] }],
    ["a date that is not ISO", { ...sampleManifest(), builtAt: "yesterday" }],
    ["a commit that is not hex", { ...sampleManifest(), commit: "HEAD" }],
  ])("returns null for %s", (_label, input) => {
    expect(parseDownloadManifest(input)).toBeNull();
  });
});

describe("the signature fields (old and new app versions read the same manifest.json)", () => {
  const signed = () => {
    const m = sampleManifest({ certificate: "openpairing-codesign.crt" }) as Record<string, unknown> & ReturnType<typeof sampleManifest>;
    m.files = m.files.map((f) => ({ ...f, signature: "self-signed" as const, ...(f.target === "linux-x64" ? { signatureFile: `${f.name}.sig` } : {}) }));
    return m;
  };

  it("parses a manifest with them, and one written before them (an unsigned release, a rollback)", () => {
    expect(parseDownloadManifest(signed())?.files.map((f) => f.signature)).toEqual(["self-signed", "self-signed"]);
    expect(parseDownloadManifest(signed())?.certificate).toBe("openpairing-codesign.crt");
    const old = parseDownloadManifest(sampleManifest());
    expect(old?.certificate).toBeUndefined();
    expect(old?.files.every((f) => f.signature === undefined)).toBe(true);
  });

  it("an app built before them still reads the new manifest (its schema, verbatim, drops unknown keys)", () => {
    const fileName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/);
    const before = z.object({
      schema: z.literal(1),
      version: z.string().regex(/^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/),
      commit: z.string().regex(/^[0-9a-f]{7,40}$/),
      builtAt: z.iso.datetime(),
      files: z.array(z.object({ target: z.enum(["win-x64", "linux-x64"]), name: fileName, size: z.number().int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/), signed: z.boolean() })).min(1),
      checksums: fileName,
    });
    expect(before.safeParse(signed()).success).toBe(true);
  });

  it("rejects an unknown signature kind and a signature file name with a path", () => {
    const m = signed();
    expect(parseDownloadManifest({ ...m, files: [{ ...m.files[0], signature: "maybe" }, m.files[1]] })).toBeNull();
    expect(parseDownloadManifest({ ...m, files: [m.files[0], { ...m.files[1], signatureFile: "../x.sig" }] })).toBeNull();
    expect(parseDownloadManifest({ ...m, certificate: ".hidden.crt" })).toBeNull();
  });

  it("a self-signed Windows file keeps the SmartScreen hint (signed: false)", () => {
    expect(needsSmartScreenHint(signed())).toBe(true);
  });
});

describe("downloadsInOrder", () => {
  it("puts Windows first, whatever the manifest's order", () => {
    expect(downloadsInOrder(sampleManifest()).map((f) => f.target)).toEqual(["win-x64", "linux-x64"]);
  });

  it("keeps a single-target manifest", () => {
    const m = sampleManifest({ files: [sampleManifest().files[0]] });
    expect(downloadsInOrder(m).map((f) => f.target)).toEqual(["linux-x64"]);
  });
});

describe("downloadHref", () => {
  it("points at Caddy's /downloads/, the name encoded", () => {
    expect(downloadHref("openpairing-0.1.0-win-x64.exe")).toBe("/downloads/openpairing-0.1.0-win-x64.exe");
    expect(downloadHref("a+b")).toBe("/downloads/a%2Bb");
  });
});

describe("formatDownloadSize", () => {
  it("shows decimal megabytes with one fraction digit in the locale", () => {
    expect(formatDownloadSize(172_412_345, "en")).toBe("172.4 MB");
    expect(formatDownloadSize(172_412_345, "de")).toBe("172,4 MB");
    expect(formatDownloadSize(1_000_000, "en")).toBe("1.0 MB");
    expect(formatDownloadSize(1_234_567_890, "en")).toBe("1,234.6 MB");
  });
});

describe("formatDownloadDate", () => {
  it("shows the UTC calendar day, long, in the locale", () => {
    expect(formatDownloadDate("2026-12-17T09:30:00.000Z", "en")).toBe("December 17, 2026");
    expect(formatDownloadDate("2026-12-17T09:30:00.000Z", "de")).toBe("17. Dezember 2026");
    // Late in the UTC day: still the 17th for everyone.
    expect(formatDownloadDate("2026-12-17T23:59:00.000Z", "en")).toBe("December 17, 2026");
  });
});

describe("needsSmartScreenHint", () => {
  it("is true while the Windows file is unsigned", () => {
    expect(needsSmartScreenHint(sampleManifest())).toBe(true);
  });

  it("is false once the Windows file is signed (signed: true)", () => {
    const m = sampleManifest();
    m.files = m.files.map((f) => (f.target === "win-x64" ? { ...f, signed: true } : f));
    expect(needsSmartScreenHint(m)).toBe(false);
  });

  it("is false without a Windows file; the Linux file's flag does not matter", () => {
    expect(needsSmartScreenHint(sampleManifest({ files: [sampleManifest().files[0]] }))).toBe(false);
  });
});

describe("runningOfflineVersion", () => {
  it("reads OPENPAIRING_VERSION, trimmed; empty or unset → null", () => {
    expect(runningOfflineVersion({ OPENPAIRING_VERSION: " 0.1.0-6c95af9 " })).toBe("0.1.0-6c95af9");
    expect(runningOfflineVersion({ OPENPAIRING_VERSION: "  " })).toBeNull();
    expect(runningOfflineVersion({})).toBeNull();
  });
});
