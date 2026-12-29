import { describe, expect, it } from "vitest";
import { downloadView } from "../view";
import { sampleManifest } from "./fixtures";

const available = (m = sampleManifest()) => ({ state: "available" as const, manifest: m });

describe("downloadView", () => {
  it("offline profile: the running version, never a download (even with a manifest)", () => {
    expect(downloadView({ offline: true, runningVersion: "0.1.0-abc1234", read: available() })).toEqual({ mode: "offline", version: "0.1.0-abc1234" });
    expect(downloadView({ offline: true, runningVersion: null, read: null })).toEqual({ mode: "offline", version: null });
  });

  it.each(["not-configured", "missing", "malformed"] as const)("hosted, %s manifest: not available yet", (reason) => {
    expect(downloadView({ offline: false, runningVersion: null, read: { state: "unavailable", reason } })).toEqual({ mode: "unavailable" });
  });

  it("hosted with a manifest: the files Windows first, the SmartScreen hint, the Linux file name", () => {
    const view = downloadView({ offline: false, runningVersion: null, read: available() });
    expect(view.mode).toBe("available");
    if (view.mode !== "available") return;
    expect(view.files.map((f) => f.target)).toEqual(["win-x64", "linux-x64"]);
    expect(view.smartScreenHint).toBe(true);
    expect(view.linuxFile).toBe("openpairing-0.1.0-6c95af9-linux-x64");
    expect(view.manifest).toEqual({ version: "0.1.0-6c95af9", builtAt: "2026-12-17T09:30:00.000Z", checksums: "SHA256SUMS" });
  });

  it("a manifest from before signing: no signature parts", () => {
    const view = downloadView({ offline: false, runningVersion: null, read: available() });
    expect(view).toMatchObject({ mode: "available", smartScreenHint: true, windowsSelfSigned: false, linuxSignature: null });
  });

  it("a self-signed release: the hint stays (signed: false), worded for a self-signed file; the Linux check with .sig and certificate", () => {
    const base = sampleManifest();
    const m = sampleManifest({
      certificate: "openpairing-codesign.crt",
      files: [
        { ...base.files[0], signature: "self-signed", signatureFile: `${base.files[0].name}.sig` },
        { ...base.files[1], signature: "self-signed" },
      ],
    });
    const view = downloadView({ offline: false, runningVersion: null, read: available(m) });
    expect(view).toMatchObject({
      mode: "available",
      smartScreenHint: true,
      windowsSelfSigned: true,
      linuxSignature: { file: "openpairing-0.1.0-6c95af9-linux-x64", signature: "openpairing-0.1.0-6c95af9-linux-x64.sig", certificate: "openpairing-codesign.crt" },
    });
    // A .sig without the certificate cannot be checked: not offered.
    const noCert = downloadView({ offline: false, runningVersion: null, read: available({ ...m, certificate: undefined }) });
    expect(noCert).toMatchObject({ linuxSignature: null });
  });

  it("a signed Windows file drops the SmartScreen hint; no Linux file → no Linux command", () => {
    const m = sampleManifest({ files: [{ ...sampleManifest().files[1], signed: true }] });
    const view = downloadView({ offline: false, runningVersion: null, read: available(m) });
    expect(view).toMatchObject({ mode: "available", smartScreenHint: false, linuxFile: null });
  });
});
