"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { visibleWorkarounds, type Readiness, type ReadinessBlock, type WorkaroundPayload } from "./blocks-logic";

/**
 * The why-blocked panel above the generate button of the three pairing views
 * (docs/plans/arbiter-flexibility.md, Phase 1).
 *
 * Always (when known): "This round will be paired as: <system>" — the active
 * stage's pairing system, which is what the engine will really use (the
 * prevention for a conversion that left the stage on the old system).
 * When something blocks the next round: each block's reason, what accepting
 * would do (overridable blocks are accepted in the dialog on generating), and
 * a button per way out. Notices (teams short of boards — final review,
 * finding 12) never block: they follow under their own title with their ways
 * out. Nothing else when the next round can be generated.
 *
 * `readOnly` (a foreign arbiter) sees the explanation but no action buttons.
 */
export function ReadinessPanel({
  readiness,
  readOnly,
  onWorkaround,
  actionIds,
}: {
  readiness: Readiness | null;
  readOnly: boolean;
  onWorkaround: (workaround: WorkaroundPayload) => void;
  actionIds: readonly string[];
}) {
  const t = useTranslations("blocks");

  if (!readiness) return null;
  const showPairedAs = readiness.pairingSystemLabel !== null && readiness.nextRoundNumber !== null;
  const notices = readiness.notices ?? [];
  if (!showPairedAs && readiness.blocks.length === 0 && notices.length === 0) return null;

  const workaroundButtons = (block: ReadinessBlock["block"]) => {
    const workarounds = readOnly ? [] : visibleWorkarounds(block, actionIds);
    if (workarounds.length === 0) return null;
    return (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
        {workarounds.map((w) =>
          w.kind === "link" && w.href ? (
            <Link key={w.id} href={w.href} className="bg-btn ghost sm" data-testid={`workaround-${w.id}`}>
              {w.label}
            </Link>
          ) : (
            <button
              key={w.id}
              type="button"
              className="bg-btn ghost sm"
              onClick={() => onWorkaround(w)}
              data-testid={`workaround-${w.id}`}
            >
              {w.label}
            </button>
          ),
        )}
      </div>
    );
  };

  return (
    <div className="print:hidden" data-testid="readiness-panel" style={{ display: "grid", gap: 8 }}>
      {showPairedAs && (
        <p data-testid="readiness-paired-as" style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }}>
          {t("panel.pairedAs", { system: readiness.pairingSystemLabel ?? "" })}
        </p>
      )}
      {readiness.blocks.length > 0 && (
        <section
          className="bg-panel warn"
          aria-labelledby="readiness-panel-title"
          style={{ padding: "10px 14px", fontSize: "0.8125rem" }}
        >
          <h3 id="readiness-panel-title" style={{ fontSize: "0.875rem", fontWeight: 600, marginBottom: 6 }}>
            {t("panel.title")}
          </h3>
          <ul style={{ display: "grid", gap: 10, listStyle: "none", padding: 0, margin: 0 }}>
            {readiness.blocks.map(({ block }) => (
              <li key={block.code} data-testid={`readiness-block-${block.code}`}>
                <p>{block.reason}</p>
                {block.detail && (
                  <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", whiteSpace: "pre-wrap" }}>{block.detail}</p>
                )}
                {block.overridable && block.consequence && (
                  <p style={{ fontSize: "0.75rem", marginTop: 2 }}>
                    {t("panel.canAccept")} {block.consequence}
                  </p>
                )}
                {workaroundButtons(block)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {notices.length > 0 && (
        <section
          className="bg-panel warn"
          aria-labelledby="readiness-notices-title"
          data-testid="readiness-notices"
          style={{ padding: "10px 14px", fontSize: "0.8125rem" }}
        >
          <h3 id="readiness-notices-title" style={{ fontSize: "0.875rem", fontWeight: 600, marginBottom: 6 }}>
            {t("panel.noticesTitle")}
          </h3>
          <ul style={{ display: "grid", gap: 10, listStyle: "none", padding: 0, margin: 0 }}>
            {notices.map(({ block }) => (
              <li key={block.code} data-testid={`readiness-notice-${block.code}`}>
                <p>{block.reason}</p>
                {workaroundButtons(block)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
