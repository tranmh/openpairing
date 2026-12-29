import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";
import ar from "../../../../messages/ar.json";
import { bundleTranslator } from "@/test/bundle-translator";
import { downloadView } from "@/lib/offline/downloads/view";
import { sampleManifest } from "@/lib/offline/downloads/__tests__/fixtures";
import { DownloadPage, JAVAFO_CREDIT, linuxVerifyCommand } from "../download-page";

// The page's text from the real bundle (the global mock echoes keys), with
// next-intl's t.rich for the one rich message.
const bundles: Record<string, Record<string, unknown>> = { en, de, ar };
let locale = "en";
vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const t = bundleTranslator(bundles[locale], namespace) as ReturnType<typeof bundleTranslator> & {
      rich: (key: string, tags: Record<string, (chunks: React.ReactNode) => React.ReactNode>) => React.ReactNode;
    };
    t.rich = (key, tags) => {
      const text = bundleTranslator(bundles[locale], namespace)(key);
      return text.split(/(<(\w+)>.*?<\/\2>)/).map((part, i, all) => {
        const m = /^<(\w+)>(.*)<\/\1>$/.exec(part);
        if (m) return <React.Fragment key={i}>{tags[m[1]](m[2])}</React.Fragment>;
        return all[i - 1] && /^<(\w+)>.*<\/\1>$/.test(all[i - 1]) ? null : part;
      });
    };
    return t;
  },
  useLocale: () => locale,
}));

function render(view: ReturnType<typeof downloadView>, loc = "en") {
  locale = loc;
  return renderToStaticMarkup(<DownloadPage view={view} locale={loc} />);
}

const hosted = (m = sampleManifest()) => downloadView({ offline: false, runningVersion: null, read: { state: "available", manifest: m } });

describe("DownloadPage", () => {
  it("lists both downloads, Windows first, with version, date, size, checksum and the file links", () => {
    const html = render(hosted());
    expect(html.indexOf('data-testid="download-win-x64"')).toBeLessThan(html.indexOf('data-testid="download-linux-x64"'));
    expect(html).toContain('href="/download/file/openpairing-0.1.0-6c95af9-win-x64.exe"');
    expect(html).toContain('href="/download/file/openpairing-0.1.0-6c95af9-linux-x64"');
    expect(html).toContain('href="/downloads/SHA256SUMS"');
    expect(html).toContain("0.1.0-6c95af9");
    expect(html).toContain("December 17, 2026");
    expect(html).toContain("172.4 MB");
    expect(html).toContain("133.1 MB");
    expect(html).toContain("a".repeat(64));
    expect(html).toContain("b".repeat(64));
    expect(html).toContain("chmod +x ./openpairing-0.1.0-6c95af9-linux-x64");
    expect(html).not.toContain('data-testid="download-unavailable"');
  });

  it("explains SmartScreen while the Windows file is unsigned, and not once it is signed", () => {
    expect(render(hosted())).toContain('data-testid="download-smartscreen"');
    expect(render(hosted())).toContain("Run anyway");
    const signed = sampleManifest();
    signed.files = signed.files.map((f) => ({ ...f, signed: true }));
    const html = render(hosted(signed));
    expect(html).not.toContain('data-testid="download-smartscreen"');
    expect(html).not.toContain("Run anyway");
  });

  it("a self-signed release: the SmartScreen hint stays, saying the file is self-signed; the Linux check with its links", () => {
    const base = sampleManifest();
    const m = sampleManifest({
      certificate: "openpairing-codesign.crt",
      files: base.files.map((f) => ({ ...f, signature: "self-signed" as const, ...(f.target === "linux-x64" ? { signatureFile: `${f.name}.sig` } : {}) })),
    });
    const html = render(hosted(m));
    expect(html).toContain('data-testid="download-smartscreen"');
    expect(html).toContain("self-signed");
    expect(html).not.toContain("not code-signed yet");
    expect(html).toContain('data-testid="download-signatures"');
    expect(html).toContain('href="/downloads/openpairing-0.1.0-6c95af9-linux-x64.sig"');
    expect(html).toContain('href="/downloads/openpairing-codesign.crt"');
    expect(html).toContain(
      linuxVerifyCommand("openpairing-0.1.0-6c95af9-linux-x64", "openpairing-0.1.0-6c95af9-linux-x64.sig", "openpairing-codesign.crt").replace(/</g, "&lt;"),
    );
    expect(html).toContain("Verified OK");
    // German too (the hint names the self-signed certificate).
    expect(render(hosted(m), "de")).toContain(de.offlineDownload.signatureHeading);
  });

  it("a release without signatures (before signing, a rollback): no signature block, the unsigned hint", () => {
    const html = render(hosted());
    expect(html).not.toContain('data-testid="download-signatures"');
    expect(html).not.toContain(".sig");
    expect(html).toContain("not code-signed yet");
  });

  it("the Linux command is the one sign.sh's signature verifies with", () => {
    expect(linuxVerifyCommand("f", "f.sig", "c.crt")).toBe("openssl dgst -sha256 -verify <(openssl x509 -in c.crt -pubkey -noout) -signature f.sig f");
  });

  it("says the download is not available yet when there is no manifest — no links, no checksums", () => {
    const html = render(downloadView({ offline: false, runningVersion: null, read: { state: "unavailable", reason: "missing" } }));
    expect(html).toContain('data-testid="download-unavailable"');
    expect(html).toContain('role="status"');
    expect(html).toContain(en.offlineDownload.notAvailableTitle);
    expect(html).not.toContain("/downloads/");
  });

  it("offline profile: the running version, nothing to download", () => {
    const html = render(downloadView({ offline: true, runningVersion: "0.1.0-abc1234", read: null }));
    expect(html).toContain('data-testid="download-offline"');
    expect(html).toContain("Version 0.1.0-abc1234");
    expect(html).not.toContain("/downloads/");
    expect(html).not.toContain('data-testid="download-unavailable"');
    const unknown = render(downloadView({ offline: true, runningVersion: null, read: null }));
    expect(unknown).toContain(en.offlineDownload.offlineVersionUnknown);
  });

  it("names the licences: AGPL source, bbpPairings and exactly “JaVaFo — rrweb.org/javafo”, linked", () => {
    const html = render(hosted());
    expect(JAVAFO_CREDIT).toBe("JaVaFo — rrweb.org/javafo");
    expect(html).toContain(`>${JAVAFO_CREDIT}</a>`);
    expect(html).toContain('href="https://www.rrweb.org/javafo/JaVaFo.htm"');
    expect(html).toContain('href="https://github.com/tranmh/openpairing"');
    expect(html).toContain(">bbpPairings</a>");
    expect(html).toContain('href="/help"');
  });

  it("does not promise sync: it is phrased as planned", () => {
    expect(en.offlineDownload.syncComing).toMatch(/planned for a later version/);
    expect(render(hosted())).toContain(en.offlineDownload.syncComing);
  });

  it("renders in German and Arabic (RTL) with the locale's number and date formats", () => {
    const deHtml = render(hosted(), "de");
    expect(deHtml).toContain("172,4 MB");
    expect(deHtml).toContain("17. Dezember 2026");
    expect(deHtml).toContain(de.offlineDownload.title);
    const arHtml = render(hosted(), "ar");
    expect(arHtml).toContain(ar.offlineDownload.title);
    // Version and checksum stay left-to-right inside the RTL page.
    expect(arHtml).toContain('dir="ltr"');
  });
});
