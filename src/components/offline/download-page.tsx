import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import { CopyableCode } from "@/components/ui/copyable-code";
import {
  countedDownloadHref,
  downloadHref,
  formatDownloadDate,
  formatDownloadSize,
  type DownloadFile,
  type DownloadTarget,
} from "@/lib/offline/downloads/manifest";
import type { DownloadView } from "@/lib/offline/downloads/view";

/** The program's public source (AGPL), as the binary's licence notes name it. */
export const SOURCE_URL = "https://github.com/tranmh/openpairing";
export const BBPPAIRINGS_URL = "https://github.com/BieremaBoyzProgramming/bbpPairings";
/** The user settled the credit: exactly "JaVaFo — rrweb.org/javafo", linked. */
export const JAVAFO_URL = "https://www.rrweb.org/javafo/JaVaFo.htm";
export const JAVAFO_CREDIT = "JaVaFo — rrweb.org/javafo";
/** Where the launcher keeps its home (offline/launcher/home.ts). */
export const DATA_PATH_WINDOWS = "%LOCALAPPDATA%\\OpenPairing";
export const DATA_PATH_LINUX = "~/.local/share/openpairing";

const TARGET_LABEL: Record<DownloadTarget, "targetWindows" | "targetLinux"> = {
  "win-x64": "targetWindows",
  "linux-x64": "targetLinux",
};

/**
 * A command or path inside a sentence: kept left-to-right in RTL locales by
 * Unicode isolates (LRI … PDI), which next-intl's plain-string values allow.
 */
export function ltr(text: string): string {
  return `\u2066${text}\u2069`;
}

const muted = { color: "var(--bg-ink2)", lineHeight: 1.6 } as const;
const link = { color: "var(--bg-accent)", textDecoration: "underline" } as const;

/**
 * The `/download` page body (docs/plans/offline-single-binary.md, Phase 2b):
 * what the offline version is, the two files with version, date, size and
 * SHA-256, how to start them, where the data lives, the requirements and the
 * licences. In the offline profile: the running version instead of a
 * download. The page (`src/app/download/page.tsx`) reads the manifest and
 * decides the view; this renders it.
 */
export function DownloadPage({ view, locale }: { view: DownloadView; locale: string }) {
  const t = useTranslations("offlineDownload");
  return (
    <article style={{ maxWidth: 860, margin: "0 auto", padding: "40px 32px 64px", overflowWrap: "anywhere" }}>
      <h1 className="bg-h1" style={{ fontSize: 32 }}>
        {t("title")}
      </h1>
      <p style={{ fontSize: 17, marginTop: 12, lineHeight: 1.5 }}>{t("lead")}</p>
      <p style={muted}>{t("whatItIs")}</p>
      <p style={muted}>{t("syncComing")}</p>

      {view.mode === "offline" ? <RunningVersion version={view.version} /> : null}
      {view.mode === "unavailable" ? <NotAvailable /> : null}
      {view.mode === "available" ? <Downloads view={view} locale={locale} /> : null}
      {view.mode === "available" ? (
        <StartInstructions smartScreenHint={view.smartScreenHint} windowsSelfSigned={view.windowsSelfSigned} linuxFile={view.linuxFile} />
      ) : null}
      {view.mode !== "offline" ? <AboutData /> : null}
      <Licences />
      <p style={{ marginTop: 28 }}>
        <a href="/help/offline" style={link}>
          {t("guideLink")}
        </a>
        {" · "}
        <a href="/help" style={link}>
          {t("helpLink")}
        </a>
      </p>
    </article>
  );
}

function RunningVersion({ version }: { version: string | null }) {
  const t = useTranslations("offlineDownload");
  return (
    <section className="bg-form-card" style={{ marginTop: 24 }} data-testid="download-offline">
      <h2 className="bg-h3" style={{ margin: "0 0 8px" }}>
        {t("offlineTitle")}
      </h2>
      <p style={{ ...muted, margin: 0 }}>{t("offlineText")}</p>
      <p style={{ margin: "8px 0 0", fontFamily: "var(--bg-mono)", fontSize: 13 }}>
        {version ? t("offlineVersion", { version }) : t("offlineVersionUnknown")}
      </p>
    </section>
  );
}

function NotAvailable() {
  const t = useTranslations("offlineDownload");
  return (
    <section className="bg-form-card" style={{ marginTop: 24 }} role="status" data-testid="download-unavailable">
      <h2 className="bg-h3" style={{ margin: "0 0 8px" }}>
        {t("notAvailableTitle")}
      </h2>
      <p style={{ ...muted, margin: 0 }}>{t("notAvailableText")}</p>
    </section>
  );
}

function Downloads({ view, locale }: { view: Extract<DownloadView, { mode: "available" }>; locale: string }) {
  const t = useTranslations("offlineDownload");
  return (
    <section style={{ marginTop: 28 }} aria-labelledby="download-files">
      <h2 id="download-files" className="bg-h2" style={{ marginBottom: 16 }}>
        {t("downloadsHeading")}
      </h2>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(min(340px, 100%), 1fr))",
          gap: 16,
        }}
      >
        {view.files.map((file) => (
          <DownloadCard key={file.target} file={file} version={view.manifest.version} builtAt={view.manifest.builtAt} locale={locale} />
        ))}
      </div>
      <p style={{ ...muted, fontSize: 13, marginTop: 14 }}>
        {t("verifyHint", { windowsCommand: ltr("certutil -hashfile <file> SHA256"), linuxCommand: ltr("sha256sum <file>") })}{" "}
        <a href={downloadHref(view.manifest.checksums)} style={link} data-testid="download-checksums">
          {t("checksumsFile")}
        </a>
      </p>
      {view.linuxSignature ? <LinuxSignature {...view.linuxSignature} /> : null}
    </section>
  );
}

/** The command that checks the Linux file's detached signature (`scripts/offline/sign.sh`). */
export function linuxVerifyCommand(file: string, signature: string, certificate: string): string {
  return `openssl dgst -sha256 -verify <(openssl x509 -in ${certificate} -pubkey -noout) -signature ${signature} ${file}`;
}

function LinuxSignature({ file, signature, certificate }: { file: string; signature: string; certificate: string }) {
  const t = useTranslations("offlineDownload");
  return (
    <div style={{ marginTop: 18 }} data-testid="download-signatures">
      <h3 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 6px" }}>{t("signatureHeading")}</h3>
      <p style={{ ...muted, fontSize: 13, margin: 0 }}>{t("signatureLinux")}</p>
      <div style={{ marginTop: 6 }}>
        <CopyableCode value={linuxVerifyCommand(file, signature, certificate)} snippetTitle={t("signatureHeading")} testId="download-verify-command" stacked />
      </div>
      <p style={{ ...muted, fontSize: 13, marginTop: 8 }}>
        <a href={downloadHref(signature)} style={link} data-testid="download-signature-file">
          {t("signatureFileLink")}
        </a>
        {" · "}
        <a href={downloadHref(certificate)} style={link} data-testid="download-certificate">
          {t("certificateLink", { name: ltr(certificate) })}
        </a>
      </p>
    </div>
  );
}

function DownloadCard({ file, version, builtAt, locale }: { file: DownloadFile; version: string; builtAt: string; locale: string }) {
  const t = useTranslations("offlineDownload");
  const platform = t(TARGET_LABEL[file.target]);
  return (
    <div className="bg-panel" style={{ minWidth: 0 }} data-testid={`download-${file.target}`}>
      <div className="bg-panel-pad">
        <h3 style={{ margin: "0 0 12px", fontSize: 17, fontWeight: 600 }}>{platform}</h3>
        <a className="bg-btn" href={countedDownloadHref(file.name)} download data-testid={`download-link-${file.target}`}>
          <Download className="size-4" aria-hidden="true" />
          {t("downloadAction", { platform })}
        </a>
        <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 14px", margin: "16px 0 0", fontSize: 13 }}>
          <dt style={{ color: "var(--bg-muted)" }}>{t("version")}</dt>
          <dd style={{ margin: 0, fontFamily: "var(--bg-mono)" }} dir="ltr">
            {version}
          </dd>
          <dt style={{ color: "var(--bg-muted)" }}>{t("released")}</dt>
          <dd style={{ margin: 0 }}>{formatDownloadDate(builtAt, locale)}</dd>
          <dt style={{ color: "var(--bg-muted)" }}>{t("size")}</dt>
          <dd style={{ margin: 0 }}>{formatDownloadSize(file.size, locale)}</dd>
        </dl>
        <div style={{ marginTop: 12 }}>
          <span className="bg-label">{t("checksum")}</span>
          <CopyableCode value={file.sha256} snippetTitle={`${t("checksum")} ${platform}`} testId={`download-sha256-${file.target}`} stacked />
        </div>
      </div>
    </div>
  );
}

function StartInstructions({ smartScreenHint, windowsSelfSigned, linuxFile }: { smartScreenHint: boolean; windowsSelfSigned: boolean; linuxFile: string | null }) {
  const t = useTranslations("offlineDownload");
  return (
    <section style={{ marginTop: 32 }} aria-labelledby="download-start">
      <h2 id="download-start" className="bg-h2" style={{ marginBottom: 12 }}>
        {t("startHeading")}
      </h2>
      <h3 style={{ fontSize: 16, fontWeight: 600, margin: "16px 0 6px" }}>{t("targetWindows")}</h3>
      <ol style={{ ...muted, paddingInlineStart: 22, margin: 0 }}>
        <li>{t("windowsStep1")}</li>
        {smartScreenHint ? (
          <li data-testid="download-smartscreen">{t(windowsSelfSigned ? "windowsSmartScreenSelfSigned" : "windowsSmartScreen")}</li>
        ) : null}
        <li>{t("windowsStep2")}</li>
      </ol>
      {linuxFile ? (
        <>
          <h3 style={{ fontSize: 16, fontWeight: 600, margin: "20px 0 6px" }}>{t("targetLinux")}</h3>
          <ol style={{ ...muted, paddingInlineStart: 22, margin: 0 }}>
            <li>
              {t("linuxStep1")}
              <div style={{ marginTop: 6 }}>
                <CopyableCode value={`chmod +x ./${linuxFile}\n./${linuxFile}`} snippetTitle={t("targetLinux")} testId="download-linux-command" multiline stacked />
              </div>
            </li>
            <li>{t("linuxStep2")}</li>
          </ol>
        </>
      ) : null}
      <p style={{ ...muted, marginTop: 14 }}>{t("stopHint")}</p>
    </section>
  );
}

function AboutData() {
  const t = useTranslations("offlineDownload");
  return (
    <>
      <section style={{ marginTop: 32 }} aria-labelledby="download-data">
        <h2 id="download-data" className="bg-h2" style={{ marginBottom: 8 }}>
          {t("dataHeading")}
        </h2>
        <p style={muted}>{t("dataText", { windowsPath: ltr(DATA_PATH_WINDOWS), linuxPath: ltr(DATA_PATH_LINUX) })}</p>
      </section>
      <section style={{ marginTop: 24 }} aria-labelledby="download-requirements">
        <h2 id="download-requirements" className="bg-h2" style={{ marginBottom: 8 }}>
          {t("requirementsHeading")}
        </h2>
        <p style={muted}>{t("requirementsText")}</p>
      </section>
    </>
  );
}

function Licences() {
  const t = useTranslations("offlineDownload");
  return (
    <section style={{ marginTop: 24 }} aria-labelledby="download-licences">
      <h2 id="download-licences" className="bg-h2" style={{ marginBottom: 8 }}>
        {t("licencesHeading")}
      </h2>
      <p style={muted}>
        {t.rich("licencesText", {
          source: (chunks) => (
            <a href={SOURCE_URL} style={link} target="_blank" rel="noopener noreferrer">
              {chunks}
            </a>
          ),
        })}
      </p>
      <p style={{ ...muted, marginBottom: 4 }}>{t("enginesText")}</p>
      <ul style={{ ...muted, paddingInlineStart: 22, margin: 0 }}>
        <li>
          <a href={BBPPAIRINGS_URL} style={link} target="_blank" rel="noopener noreferrer">
            bbpPairings
          </a>{" "}
          (Apache License 2.0)
        </li>
        <li>
          <a href={JAVAFO_URL} style={link} target="_blank" rel="noopener noreferrer" data-testid="download-javafo">
            {JAVAFO_CREDIT}
          </a>
        </li>
      </ul>
    </section>
  );
}
