import type { DownloadManifest } from "../manifest";

/** A manifest as `scripts/offline/release-manifest.ts` writes it. */
export function sampleManifest(overrides: Partial<DownloadManifest> = {}): DownloadManifest {
  return {
    schema: 1,
    version: "0.1.0-6c95af9",
    commit: "6c95af99aa11bb22cc33dd44ee55ff6677889900",
    builtAt: "2026-12-17T09:30:00.000Z",
    files: [
      { target: "linux-x64", name: "openpairing-0.1.0-6c95af9-linux-x64", size: 172_412_345, sha256: "a".repeat(64), signed: false },
      { target: "win-x64", name: "openpairing-0.1.0-6c95af9-win-x64.exe", size: 133_098_765, sha256: "b".repeat(64), signed: false },
    ],
    checksums: "SHA256SUMS",
    ...overrides,
  };
}
