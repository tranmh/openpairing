import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { FlaskConical } from "lucide-react";

/**
 * The TEST banner on every dashboard page of a test copy
 * (docs/plans/arbiter-flexibility.md, Phase 6), rendered by the tournament
 * layout above the hero. Warn colours with inverse text (WCAG AA, ~5.3:1)
 * and a text label, so it never depends on colour alone.
 */
export async function TestCopyBanner({ original }: { original: { id: string; name: string } | null }) {
  const t = await getTranslations("testCopy");
  return (
    <div
      role="note"
      aria-label={t("banner.label")}
      data-testid="test-copy-banner"
      className="print:hidden"
      style={{
        background: "var(--bg-warn)",
        color: "var(--bg-inv)",
        padding: "10px 16px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "6px 12px",
        fontSize: "0.8125rem",
        lineHeight: 1.4,
      }}
    >
      <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, letterSpacing: "0.06em" }}>
        <FlaskConical aria-hidden="true" size={16} />
        {t("banner.title")}
      </strong>
      <span style={{ flex: "1 1 280px", minWidth: 0 }}>{t("banner.text")}</span>
      {original ? (
        <Link
          href={`/tournaments/${original.id}`}
          data-testid="test-copy-original-link"
          style={{ color: "inherit", textDecoration: "underline", fontWeight: 600, overflowWrap: "anywhere" }}
        >
          {t("banner.original", { name: original.name })}
        </Link>
      ) : (
        <span>{t("banner.originalGone")}</span>
      )}
    </div>
  );
}
