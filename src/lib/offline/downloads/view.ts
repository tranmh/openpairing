/**
 * What the `/download` page shows (docs/plans/offline-single-binary.md,
 * Phase 2b). Pure: the page gathers the inputs, this decides.
 *
 * - In the offline profile the program cannot download itself from a server
 *   it may not reach: the page shows the running version, nothing to
 *   download (Phase 3 may add "a newer release is available" once the binary
 *   talks to the site).
 * - Hosted with a manifest: the downloads, Windows first.
 * - Hosted without one (fresh install, development, a deploy that never
 *   shipped binaries, a damaged file): "not available yet".
 * - Signatures (docs/plans/offline-single-binary.md, "Code signing"): a
 *   self-signed Windows file keeps the SmartScreen hint, worded for a signed
 *   file; a Linux file with a detached signature and a certificate in the
 *   release gets the command that checks it. A manifest written before
 *   signing has neither.
 */
import { downloadsInOrder, needsSmartScreenHint, type DownloadFile, type DownloadManifest } from "./manifest";
import type { ManifestRead } from "./read";

export type DownloadView =
  | { mode: "offline"; version: string | null }
  | { mode: "unavailable" }
  | {
      mode: "available";
      manifest: Pick<DownloadManifest, "version" | "builtAt" | "checksums">;
      files: DownloadFile[];
      /** The Windows file has no trusted signature: explain SmartScreen's "More info" → "Run anyway". */
      smartScreenHint: boolean;
      /** …and it carries OpenPairing's own, self-signed signature (the hint says so). */
      windowsSelfSigned: boolean;
      /** The Linux file's detached signature and the certificate to check it with, when the release has both. */
      linuxSignature: { file: string; signature: string; certificate: string } | null;
      /** The Linux file's name, for the `chmod +x` line (null when no Linux file). */
      linuxFile: string | null;
    };

export function downloadView(input: { offline: boolean; runningVersion: string | null; read: ManifestRead | null }): DownloadView {
  if (input.offline) return { mode: "offline", version: input.runningVersion };
  if (!input.read || input.read.state !== "available") return { mode: "unavailable" };
  const { manifest } = input.read;
  const files = downloadsInOrder(manifest);
  const windows = files.find((f) => f.target === "win-x64");
  const linux = files.find((f) => f.target === "linux-x64");
  return {
    mode: "available",
    manifest: { version: manifest.version, builtAt: manifest.builtAt, checksums: manifest.checksums },
    files,
    smartScreenHint: needsSmartScreenHint(manifest),
    windowsSelfSigned: windows?.signature === "self-signed",
    linuxSignature:
      linux?.signatureFile && manifest.certificate ? { file: linux.name, signature: linux.signatureFile, certificate: manifest.certificate } : null,
    linuxFile: linux?.name ?? null,
  };
}
