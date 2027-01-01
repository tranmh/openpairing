import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LocateButton } from "@/components/public/locate-button";
import { getFormat } from "@/i18n/get-format";
import { NEARBY_PAGE_SIZE, RADII, readNearbyQuery, searchNearby, TIME_CONTROLS } from "@/lib/geo/nearby";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nearby");
  return { title: buildPageTitle({ page: t("title") }), description: t("intro") };
}

/** Tournaments within a distance of a postal code (docs/plans/waitlist-fees-nearby-hotels.md). */
export default async function NearbyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = readNearbyQuery((name) => (typeof sp[name] === "string" ? sp[name] : null));
  const [t, tc, tl, format, result] = await Promise.all([getTranslations("nearby"), getTranslations("timeControlType"), getTranslations("landing"), getFormat(), q.plz ? searchNearby(q) : null]);
  const pages = result ? Math.ceil(result.total / NEARBY_PAGE_SIZE) : 0;
  const href = (page: number) => `?${new URLSearchParams({ plz: q.plz, radius: String(q.radius), ...(q.timeControl ? { tc: q.timeControl } : {}), from: q.from, to: q.to, sort: q.sort, page: String(page) })}`;
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="bg-h2" style={{ fontSize: "1.5rem", margin: "0 0 6px" }}>{t("title")}</h1>
      <p style={{ margin: "0 0 18px", fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{t("intro")}</p>
      <form method="get" className="bg-form-card" data-testid="nearby-form" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end" }}>
        <div className="bg-field" style={{ width: 150 }}>
          <label className="bg-label" htmlFor="plz">{t("plz")}</label>
          <input id="plz" name="plz" className="bg-input" inputMode="numeric" pattern="\d{5}" maxLength={5} required autoComplete="postal-code" defaultValue={q.plz} key={q.plz} />
        </div>
        <LocateButton />
        <div className="bg-field" style={{ width: 130 }}>
          <label className="bg-label" htmlFor="radius">{t("radius")}</label>
          <select id="radius" name="radius" className="bg-select" defaultValue={q.radius}>
            {RADII.map((r) => <option key={r} value={r}>{r} km</option>)}
          </select>
        </div>
        <div className="bg-field" style={{ width: 150 }}>
          <label className="bg-label" htmlFor="tc">{t("timeControl")}</label>
          <select id="tc" name="tc" className="bg-select" defaultValue={q.timeControl ?? ""}>
            <option value="">{t("any")}</option>
            {TIME_CONTROLS.map((c) => <option key={c} value={c}>{tc(c)}</option>)}
          </select>
        </div>
        <div className="bg-field" style={{ width: 165 }}>
          <label className="bg-label" htmlFor="from">{t("from")}</label>
          <input id="from" name="from" type="date" className="bg-input" defaultValue={q.from} />
        </div>
        <div className="bg-field" style={{ width: 165 }}>
          <label className="bg-label" htmlFor="to">{t("to")}</label>
          <input id="to" name="to" type="date" className="bg-input" defaultValue={q.to} />
        </div>
        <div className="bg-field" style={{ width: 160 }}>
          <label className="bg-label" htmlFor="sort">{t("sort")}</label>
          <select id="sort" name="sort" className="bg-select" defaultValue={q.sort}>
            <option value="distance">{t("byDistance")}</option>
            <option value="date">{t("byDate")}</option>
          </select>
        </div>
        <button type="submit" className="bg-btn acc">{t("search")}</button>
      </form>

      {q.plz && !result && <p role="alert" style={{ marginTop: 18, color: "var(--bg-err)" }}>{t("unknownPlz", { plz: q.plz })}</p>}
      {result && (
        <section aria-live="polite" style={{ marginTop: 22 }}>
          <h2 className="bg-h3" style={{ marginBottom: 12 }}>
            {t("found", { count: result.total, km: q.radius, place: `${result.place.code} ${result.place.name}` })}
          </h2>
          <ul data-testid="nearby-results" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
            {result.items.map((r) => (
              <li key={r.id} className="bg-panel" style={{ padding: "12px 14px" }}>
                <Link href={`/public/tournaments/${r.slug}`} style={{ fontWeight: 600, textDecoration: "underline", overflowWrap: "anywhere" }}>{r.name}</Link>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 6, fontSize: "0.8125rem" }}>
                  <strong data-testid="distance">{format.number(r.km, { maximumFractionDigits: r.km < 10 ? 1 : 0 })} km</strong>
                  <span>{format.dayRange(r.dateFrom, r.dateTo) || t("noDate")}</span>
                  {r.location && <span style={{ overflowWrap: "anywhere" }}>{r.location}</span>}
                  {r.timeControlType && <span>{tc(r.timeControlType as "RAPID")}</span>}
                  <span>{r.free === null ? t("noLimit") : r.free === 0 ? t("full") : t("free", { count: r.free })}</span>
                </div>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav aria-label={t("pages")} style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 14, fontSize: "0.8125rem" }}>
              {q.page > 1 && <Link className="bg-btn ghost sm" href={href(q.page - 1)}>{t("previous")}</Link>}
              <span>{q.page} / {pages}</span>
              {q.page < pages && <Link className="bg-btn ghost sm" href={href(q.page + 1)}>{t("next")}</Link>}
            </nav>
          )}
        </section>
      )}
      <p style={{ marginTop: 26, fontSize: "0.75rem", color: "var(--bg-muted)" }}>
        {t("noPlaceNote")} <Link href="/public/tournaments" style={{ textDecoration: "underline" }}>{tl("explorerHeading")}</Link>.{" "}
        {t("source")} <a href="https://www.geonames.org" style={{ textDecoration: "underline" }} rel="noopener noreferrer">GeoNames</a> (<a href="https://creativecommons.org/licenses/by/4.0/" style={{ textDecoration: "underline" }} rel="noopener noreferrer license">CC BY 4.0</a>).
      </p>
    </div>
  );
}
