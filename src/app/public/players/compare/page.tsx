import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import {
  COMPARE_RATING_TYPES,
  loadComparePlayer,
  loadCompareOgData,
  loadComparison,
  type ComparePlayer,
  type CompareRatingType,
} from "@/lib/public/compare-players";
import { CompareChart } from "@/components/profile/compare-chart";
import { CompareOpponentPicker } from "@/components/profile/compare-opponent-picker";

export const dynamic = "force-dynamic";

/**
 * Head-to-head player compare: `?a=<slug>&b=<slug>` renders a face-off with
 * per-type ratings, peak, 12-month trend, and an overlaid rating-history
 * chart. With only `a` set (the "Vergleichen" button's entry path) it shows
 * player A plus an opponent picker; with neither, two pickers.
 */

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const single = (v: string | string[] | undefined): string | undefined =>
  typeof v === "string" && v.length > 0 ? v : undefined;

/** Rating-type column labels reuse the public rating-lookup table's keys. */
const TYPE_LABEL_KEY: Record<
  CompareRatingType,
  "colDwz" | "colElo" | "colRapid" | "colBlitz"
> = {
  DWZ: "colDwz",
  FIDE_STANDARD: "colElo",
  FIDE_RAPID: "colRapid",
  FIDE_BLITZ: "colBlitz",
};

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const sp = await props.searchParams;
  const a = single(sp.a);
  const b = single(sp.b);
  const t = await getTranslations("playerCompare");
  // Parameterized comparisons shouldn't be crawled as distinct pages.
  const robots = { index: false, follow: true };

  if (a && b) {
    // Cheap OG loader (no per-tournament aggregation) — the page itself
    // re-resolves via loadComparison.
    const og = await loadCompareOgData(a, b);
    if (og) {
      const title = t("metaTitle", { a: og.a.name, b: og.b.name });
      return {
        title: buildPageTitle({ page: title }),
        robots,
        openGraph: {
          title,
          images: [
            `/api/og/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`,
          ],
        },
      };
    }
  }
  return { title: buildPageTitle({ page: t("title") }), robots };
}

export default async function ComparePlayersPage(props: PageProps) {
  const sp = await props.searchParams;
  const a = single(sp.a);
  const b = single(sp.b);
  const t = await getTranslations("playerCompare");
  const tr = await getTranslations("ratingLookup");

  const header = (
    <>
      <h1 className="bg-h1">{t("title")}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 20 }}>
        {t("explainer")}
      </p>
    </>
  );

  // ── Neither side set: explainer + two pickers. ──
  if (!a && !b) {
    return (
      <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
        {header}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
            gap: 24,
          }}
        >
          <section>
            <h2 className="bg-h2" style={{ marginBottom: 12 }}>
              {t("pickFirst")}
            </h2>
            <CompareOpponentPicker pick="a" />
          </section>
          <section>
            <h2 className="bg-h2" style={{ marginBottom: 12 }}>
              {t("pickSecond")}
            </h2>
            <CompareOpponentPicker pick="b" autoFocus={false} />
          </section>
        </div>
      </div>
    );
  }

  // ── One side set (the profile page's "Vergleichen" entry path). ──
  if (!a || !b) {
    const fixedSlug = (a ?? b)!;
    const missingPick = a ? "b" : "a";
    const player = await loadComparePlayer(fixedSlug);
    return (
      <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
        {header}
        {player ? (
          <div style={{ maxWidth: 480, marginBottom: 24 }}>
            <PlayerCard player={player} profileLinkLabel={t("profileLink")} />
          </div>
        ) : (
          <p style={{ color: "var(--bg-err, #a33)", marginBottom: 24 }}>
            {t("notFound", { slug: fixedSlug })}
          </p>
        )}
        <h2 className="bg-h2" style={{ marginBottom: 12 }}>
          {t("pickOpponent")}
        </h2>
        <CompareOpponentPicker
          pick={player ? missingPick : "a"}
          aSlug={player && a ? a : undefined}
          bSlug={player && b ? b : undefined}
        />
      </div>
    );
  }

  // ── Both set: the face-off. ──
  const result = await loadComparison(a, b);

  if (result.kind === "not-found") {
    const missing: { slug: string; pick: "a" | "b" }[] = [];
    if (!result.a) missing.push({ slug: a, pick: "a" });
    if (!result.b) missing.push({ slug: b, pick: "b" });
    const found = result.a ?? result.b;
    return (
      <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
        {header}
        {missing.map((m) => (
          <p key={m.pick} style={{ color: "var(--bg-err, #a33)", marginBottom: 12 }}>
            {t("notFound", { slug: m.slug })}
          </p>
        ))}
        {found && (
          <div style={{ maxWidth: 480, margin: "12px 0 24px" }}>
            <PlayerCard player={found} profileLinkLabel={t("profileLink")} />
          </div>
        )}
        <h2 className="bg-h2" style={{ marginBottom: 12 }}>
          {t("pickOpponent")}
        </h2>
        <CompareOpponentPicker
          pick={missing[0]?.pick ?? "b"}
          aSlug={result.a ? a : undefined}
          bSlug={result.b ? b : undefined}
        />
      </div>
    );
  }

  const { a: playerA, b: playerB, sharedType, overlay, statsA, statsB } = result;

  const typeLabel = sharedType ? tr(TYPE_LABEL_KEY[sharedType]) : null;
  const ratingRows = COMPARE_RATING_TYPES.filter(
    (type) => playerA.ratings[type] != null || playerB.ratings[type] != null,
  );
  const chartPoints = overlay.length >= 2 ? overlay : [];

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      {header}

      {result.samePlayer && (
        <p style={{ color: "var(--bg-muted, #666)", marginBottom: 16 }}>
          {t("samePlayer")}
        </p>
      )}

      {/* Face-off header: two identity cards around a VS motif. */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr auto 1fr",
          gap: 16,
          alignItems: "stretch",
          marginBottom: 24,
        }}
      >
        <PlayerCard player={playerA} profileLinkLabel={t("profileLink")} />
        <div
          aria-hidden="true"
          style={{
            alignSelf: "center",
            fontSize: "1.25rem",
            fontWeight: 700,
            color: "var(--bg-muted)",
            padding: "0 4px",
          }}
        >
          vs
        </div>
        <PlayerCard player={playerB} profileLinkLabel={t("profileLink")} />
      </div>

      {/* Stat comparison rows. */}
      <section style={{ marginBottom: 24 }}>
        <h2 className="bg-h2" style={{ marginBottom: 12 }}>
          {t("statsHeading")}
        </h2>
        <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
          <table className="bg-table">
            <thead>
              <tr>
                <th style={{ width: "34%" }} />
                <th className="right">{playerA.name}</th>
                <th className="right">{playerB.name}</th>
              </tr>
            </thead>
            <tbody>
              {ratingRows.map((type) => (
                <StatRow
                  key={type}
                  label={tr(TYPE_LABEL_KEY[type])}
                  a={playerA.ratings[type] ?? null}
                  b={playerB.ratings[type] ?? null}
                />
              ))}
              {statsA && statsB && (
                <>
                  <StatRow
                    label={`${t("peak")}${typeLabel ? ` (${typeLabel})` : ""}`}
                    a={statsA.peak}
                    b={statsB.peak}
                  />
                  <StatRow
                    label={`${t("trend12m")}${typeLabel ? ` (${typeLabel})` : ""}`}
                    a={statsA.delta12m}
                    b={statsB.delta12m}
                    signed
                  />
                </>
              )}
            </tbody>
          </table>
        </div>
        {sharedType === null && (
          <p style={{ color: "var(--bg-muted, #666)", marginTop: 8, fontSize: "0.8125rem" }}>
            {t("noSharedType")}
          </p>
        )}
      </section>

      {/* Overlaid rating-history chart. */}
      {sharedType !== null &&
        (chartPoints.length >= 2 ? (
          <CompareChart
            nameA={playerA.name}
            nameB={playerB.name}
            typeLabel={typeLabel ?? sharedType}
            points={chartPoints}
          />
        ) : (
          <p style={{ color: "var(--bg-muted, #666)", fontSize: "0.8125rem" }}>
            {t("noHistory")}
          </p>
        ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Server-rendered pieces                                              */
/* ------------------------------------------------------------------ */

function PlayerCard({
  player,
  profileLinkLabel,
}: {
  player: ComparePlayer;
  profileLinkLabel: string;
}) {
  return (
    <div className="bg-form-card" style={{ margin: 0, minWidth: 0 }}>
      <h2
        className="bg-h2"
        style={{ marginBottom: 6, overflowWrap: "anywhere" }}
      >
        {player.name}
      </h2>
      <div
        style={{
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
          alignItems: "center",
          marginBottom: 8,
        }}
      >
        {player.title && <span className="bg-tag">{player.title}</span>}
        {player.club && (
          <span style={{ color: "var(--bg-ink2)", fontSize: "0.8125rem" }}>
            {player.club}
          </span>
        )}
      </div>
      <Link
        href={`/public/players/${encodeURIComponent(player.slug)}`}
        style={{ fontSize: "0.8125rem", color: "var(--bg-accent)", textDecoration: "underline" }}
      >
        {profileLinkLabel}
      </Link>
    </div>
  );
}

/** One comparison row; the better (higher) value gets a subtle highlight —
 *  bold + ok-color, never color alone. `signed` prefixes +/− (trend rows). */
function StatRow({
  label,
  a,
  b,
  signed = false,
}: {
  label: string;
  a: number | null;
  b: number | null;
  signed?: boolean;
}) {
  const fmt = (v: number | null) =>
    v === null ? "—" : signed && v > 0 ? `+${v}` : String(v);
  const aBetter = a !== null && (b === null || a > b);
  const bBetter = b !== null && (a === null || b > a);
  const cellStyle = (better: boolean, v: number | null): React.CSSProperties => ({
    fontWeight: better ? 600 : 400,
    color: better
      ? "var(--bg-ok)"
      : signed && v !== null && v < 0
        ? "var(--bg-err)"
        : undefined,
  });
  return (
    <tr>
      <td style={{ color: "var(--bg-muted)", fontSize: "0.75rem" }}>{label}</td>
      <td className="num right" style={cellStyle(aBetter, a)}>
        {fmt(a)}
      </td>
      <td className="num right" style={cellStyle(bBetter, b)}>
        {fmt(b)}
      </td>
    </tr>
  );
}
