/**
 * The public manifest of the offline binaries (docs/plans/offline-single-binary.md,
 * Phase 2b): `downloads/manifest.json` on the server, written by
 * `scripts/offline/release-manifest.ts` at deploy time, read by the `/download`
 * page (and, in Phase 3, by the binary's "newer release?" check).
 *
 * Pure: the schema, the parse (anything unexpected → null, never a throw)
 * and the formatting the page shows. No file system, no Next.
 */
import { z } from "zod";

export const DOWNLOAD_MANIFEST_SCHEMA = 1;

/** The targets the page offers, in the order it shows them. */
export const DOWNLOAD_TARGETS = ["win-x64", "linux-x64"] as const;
export type DownloadTarget = (typeof DOWNLOAD_TARGETS)[number];

/** A file name the server serves under /downloads/: no path, no leading dot. */
const fileName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/);

/** How a file is signed (`scripts/offline/package-binary.ts` `signatureState`). */
export const SIGNATURE_KINDS = ["none", "self-signed", "trusted"] as const;

/*
 * Compatibility: old and new app versions read the same manifest.json. Zod's
 * `z.object` drops keys it does not know, so an older app reads a manifest
 * with the signature fields below unchanged; they are optional, so this app
 * reads a manifest written before them (an unsigned release, `--rollback`).
 * `schema` stays 1.
 */
const downloadFile = z.object({
  target: z.enum(DOWNLOAD_TARGETS),
  name: fileName,
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /**
   * Signed with a certificate Windows trusts; the Windows SmartScreen hint is
   * shown only while false. A self-signed file stays false (SmartScreen still warns).
   */
  signed: z.boolean(),
  /** Informational: none / self-signed / trusted. Absent in manifests written before signing. */
  signature: z.enum(SIGNATURE_KINDS).optional(),
  /** A detached signature beside the file (the Linux file: `<name>.sig`). */
  signatureFile: fileName.optional(),
});

/** A release version as the manifest names it (also what the offline app reports about itself, Phase 3c). */
export const APP_VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/;

export const downloadManifestSchema = z.object({
  schema: z.literal(DOWNLOAD_MANIFEST_SCHEMA),
  version: z.string().regex(APP_VERSION_RE),
  commit: z.string().regex(/^[0-9a-f]{7,40}$/),
  builtAt: z.iso.datetime(),
  files: z
    .array(downloadFile)
    .min(1)
    .refine((files) => new Set(files.map((f) => f.target)).size === files.length, "one file per target"),
  /** The checksum list beside the files (`sha256sum -c` format). */
  checksums: fileName,
  /** The public certificate the signatures verify with (`openpairing-codesign.crt`), when the release has one. */
  certificate: fileName.optional(),
});

export type DownloadManifest = z.infer<typeof downloadManifestSchema>;
export type DownloadFile = z.infer<typeof downloadFile>;

/** The manifest, or null for anything that is not one (wrong shape, wrong schema, not JSON). */
export function parseDownloadManifest(input: unknown): DownloadManifest | null {
  let value = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      return null;
    }
  }
  const parsed = downloadManifestSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The files in the page's order (Windows first). */
export function downloadsInOrder(manifest: DownloadManifest): DownloadFile[] {
  return DOWNLOAD_TARGETS.flatMap((t) => manifest.files.filter((f) => f.target === t));
}

/** Where the server serves a file of the manifest (Caddy, never the app). */
export function downloadHref(name: string): string {
  return `/downloads/${encodeURIComponent(name)}`;
}

/** The download button's link: through the app's counter (Phase 3c), which redirects to `downloadHref(name)`. */
export function countedDownloadHref(name: string): string {
  return `/download/file/${encodeURIComponent(name)}`;
}

/**
 * A size in megabytes as a person reads it ("164.3 MB"; decimal units, as the
 * operating systems' download dialogs show), in the page's locale.
 */
export function formatDownloadSize(bytes: number, locale: string): string {
  const value = bytes / 1_000_000;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(value)} MB`;
}

/** The build date as a calendar date in the page's locale (UTC: the same day for everyone). */
export function formatDownloadDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso));
}

/** Whether the page must explain the SmartScreen warning (a Windows file without a trusted signature). */
export function needsSmartScreenHint(manifest: DownloadManifest): boolean {
  return manifest.files.some((f) => f.target === "win-x64" && !f.signed);
}

/** The version a launcher-started offline server runs (`OPENPAIRING_VERSION`, set by the launcher), else null. */
export function runningOfflineVersion(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  return env.OPENPAIRING_VERSION?.trim() || null;
}
