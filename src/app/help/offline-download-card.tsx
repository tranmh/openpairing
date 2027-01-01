import { useTranslations } from "next-intl";

/**
 * The help page's pointer to the offline binaries (`/download`,
 * docs/plans/offline-single-binary.md, Phase 2b): one card after the help
 * sections, in every locale through `offlineDownload.*`.
 */
export function OfflineDownloadCard() {
  const t = useTranslations("offlineDownload");
  return (
    <section className="bg-form-card" style={{ marginTop: 32 }} aria-labelledby="help-offline-download">
      <h2 id="help-offline-download" className="bg-h3" style={{ margin: "0 0 8px" }}>
        {t("helpCardTitle")}
      </h2>
      <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, margin: "0 0 10px" }}>{t("helpCardText")}</p>
      <a href="/download" className="hover:underline" style={{ color: "var(--bg-accent)", fontSize: "0.875rem" }}>
        {t("helpCardLink")}
      </a>
      {" · "}
      <a href="/help/offline" className="hover:underline" style={{ color: "var(--bg-accent)", fontSize: "0.875rem" }}>
        {t("guideLink")}
      </a>
    </section>
  );
}
