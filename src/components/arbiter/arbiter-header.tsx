import Image from "next/image";
import { useTranslations } from "next-intl";
import type { ArbiterPayload, CanonicalArbiter } from "./types";

interface ArbiterHeaderProps {
  arbiter: ArbiterPayload;
  earliestYear: number | null;
}

/**
 * Board Grid styled arbiter header. The canonical variant renders the
 * gradient band + overlapping circular avatar pattern from the design
 * (screens-team-event.jsx → ArbiterProfile). Stub variant is a quieter
 * fallback for unclaimed arbiters.
 */
export function ArbiterHeader({ arbiter, earliestYear }: ArbiterHeaderProps) {
  if (arbiter.kind === "stub") return <StubHeader arbiter={arbiter} />;
  return <CanonicalHeader arbiter={arbiter} earliestYear={earliestYear} />;
}

function CanonicalHeader({
  arbiter,
  earliestYear,
}: {
  arbiter: CanonicalArbiter;
  earliestYear: number | null;
}) {
  const t = useTranslations("arbiterProfile.header");
  const initials = arbiter.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();

  return (
    <div data-testid="arbiter-header">
      {/* Gradient band */}
      <div
        style={{
          height: 160,
          background:
            "linear-gradient(135deg, var(--bg-dark), var(--bg-accent))",
          borderBottom: "4px solid var(--bg-accent)",
        }}
        aria-hidden="true"
      />

      {/* Avatar overlap + identity row */}
      <div
        style={{
          padding: "0 32px",
          marginTop: -44,
          display: "flex",
          alignItems: "flex-end",
          gap: 18,
          flexWrap: "wrap",
        }}
      >
        {arbiter.avatarUrl ? (
          <Image
            src={arbiter.avatarUrl}
            alt={arbiter.name}
            width={88}
            height={88}
            unoptimized
            style={{
              width: 88,
              height: 88,
              borderRadius: "50%",
              border: "4px solid var(--bg-bg)",
              objectFit: "cover",
            }}
          />
        ) : (
          <div
            className="bg-avatar lg"
            style={{
              width: 88,
              height: 88,
              fontSize: "1.875rem",
              border: "4px solid var(--bg-bg)",
            }}
            aria-hidden="true"
          >
            {initials || "?"}
          </div>
        )}
        <div style={{ paddingBottom: 8, minWidth: 0 }}>
          <h1
            style={{
              margin: 0,
              fontSize: "1.875rem",
              letterSpacing: "-.02em",
              fontWeight: 600,
              lineHeight: 1.1,
            }}
          >
            {arbiter.name}
          </h1>
          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "center",
              marginTop: 6,
              fontSize: "0.8125rem",
              color: "var(--bg-ink2)",
              flexWrap: "wrap",
            }}
          >
            {arbiter.arbiterTitle && (
              <span className="bg-tag muted">{arbiter.arbiterTitle}</span>
            )}
            {arbiter.arbiterFederation && (
              <span className="bg-tag muted">{arbiter.arbiterFederation}</span>
            )}
            {earliestYear !== null && (
              <span style={{ color: "var(--bg-muted)" }}>
                {t("since", { year: earliestYear })}
              </span>
            )}
          </div>
          {arbiter.bio && (
            <p
              style={{
                marginTop: 10,
                maxWidth: 640,
                color: "var(--bg-ink2)",
                fontSize: "0.8125rem",
                lineHeight: 1.55,
              }}
            >
              {arbiter.bio}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function StubHeader({
  arbiter,
}: {
  arbiter: Extract<ArbiterPayload, { kind: "stub" }>;
}) {
  const t = useTranslations("arbiterProfile.stub");
  const display = arbiter.rawNames[0] ?? arbiter.normalizedName;
  return (
    <div data-testid="arbiter-header-stub">
      <div
        style={{
          height: 120,
          background:
            "linear-gradient(135deg, var(--bg-dark), var(--bg-accent))",
          borderBottom: "4px solid var(--bg-accent)",
          opacity: 0.7,
        }}
        aria-hidden="true"
      />
      <div style={{ padding: "20px 32px" }}>
        <h1
          style={{
            margin: 0,
            fontSize: "1.625rem",
            letterSpacing: "-.02em",
            fontWeight: 600,
          }}
        >
          {display}
        </h1>
        <p style={{ marginTop: 8, color: "var(--bg-muted)", fontSize: "0.8125rem" }}>
          {t("title")}
        </p>
        <p
          style={{
            marginTop: 6,
            color: "var(--bg-muted)",
            fontSize: "0.75rem",
          }}
        >
          {t("noindexNote")}
        </p>
      </div>
    </div>
  );
}
