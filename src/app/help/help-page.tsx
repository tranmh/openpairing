import type { ReactNode } from "react";
import Link from "next/link";
import { CopyableCode } from "@/components/ui/copyable-code";
import { resolveHelpCode, type HelpContent, type HelpSection } from "./content";
import { HELP_AUDIENCES, HELP_PATHS, helpGroup, movedHelpAnchors, type HelpAudience } from "./audiences";
import { MovedHelpAnchor } from "./moved-anchor";
import { searchHelp } from "./search";

function AudienceNav({ content, current }: { content: HelpContent; current?: HelpAudience }) {
  return (
    <nav aria-label={content.pageTitle} className="help-audiences">
      {HELP_AUDIENCES.map((audience) => (
        <Link
          key={audience}
          href={HELP_PATHS[audience]}
          className={audience === current ? "on" : undefined}
          aria-current={audience === current ? "page" : undefined}
        >
          {helpGroup(content, audience).title}
        </Link>
      ))}
    </nav>
  );
}

function HelpSearchForm({ query, label }: { query: string; label: string }) {
  return (
    // A plain GET form: the results are rendered on the server (/help?q=…) and
    // can be linked to; the content itself never ships to the browser twice.
    <form action="/help" method="get" role="search" className="help-search">
      <input type="search" name="q" defaultValue={query} aria-label={label} className="bg-input" maxLength={80} />
      <button type="submit" className="bg-btn">
        {label}
      </button>
    </form>
  );
}

function TableOfContents({ title, sections }: { title: string; sections: HelpSection[] }) {
  return (
    <nav aria-labelledby="help-toc" className="help-toc">
      <h2 id="help-toc" className="bg-h3">
        {title}
      </h2>
      <ul>
        {sections.map((section) => (
          <li key={section.id}>
            <a href={`#${section.id}`} className="hover:underline">
              {section.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function SectionCards({
  sections,
  origin,
}: {
  sections: HelpSection[];
  origin: string;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {sections.map((section) => (
        <div key={section.id} id={section.id} style={{ scrollMarginTop: 32 }}>
          <h3
            style={{
              margin: "0 0 12px",
              fontSize: "1.125rem",
              fontWeight: 600,
              letterSpacing: "-.01em",
            }}
          >
            {section.title}
          </h3>
          <div
            style={{
              display: "grid",
              // min(…, 100%) + minWidth 0 on the cards: a long code line must
              // scroll inside its block, never widen the grid or the page.
              gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))",
              gap: 12,
            }}
          >
            {section.items.map((item, i) => (
              <div key={i} className="bg-panel" style={{ minWidth: 0 }}>
                <div className="bg-panel-pad">
                  <div
                    style={{
                      fontFamily: "var(--bg-mono)",
                      fontSize: "0.625rem",
                      letterSpacing: ".16em",
                      textTransform: "uppercase",
                      color: "var(--bg-accent)",
                      marginBottom: 6,
                    }}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </div>
                  <h4
                    style={{
                      margin: "0 0 8px",
                      fontSize: "0.9375rem",
                      fontWeight: 600,
                      lineHeight: 1.3,
                      display: "flex",
                      gap: 8,
                      flexWrap: "wrap",
                      alignItems: "baseline",
                    }}
                  >
                    {item.title}
                    {item.badges?.map((badge) => (
                      <span key={badge} className="bg-tag muted">
                        {badge}
                      </span>
                    ))}
                  </h4>
                  <p
                    style={{
                      color: "var(--bg-ink2)",
                      fontSize: "0.8125rem",
                      lineHeight: 1.55,
                      margin: 0,
                      // Long URLs / flags in the prose (e.g. /public/kiosk/…
                      // query strings) must wrap instead of widening the page.
                      overflowWrap: "anywhere",
                    }}
                  >
                    {item.content}
                  </p>
                  {item.code ? (
                    <div style={{ marginTop: 10 }}>
                      <CopyableCode
                        value={resolveHelpCode(item.code, origin)}
                        snippetTitle={item.title}
                        testId="help-code"
                        stacked
                      />
                    </div>
                  ) : null}
                  {item.href ? (
                    <a
                      href={item.href.url}
                      className="hover:underline"
                      style={{
                        display: "inline-block",
                        marginTop: 10,
                        color: "var(--bg-accent)",
                        fontSize: "0.8125rem",
                      }}
                    >
                      {item.href.label}
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function HelpPage({
  content,
  origin,
  audience,
  query = "",
  labels,
  after,
}: {
  content: HelpContent;
  /** Server base URL substituted for `{origin}` in code snippets. */
  origin: string;
  audience: HelpAudience;
  /** Search words: the page shows the matches of the whole help instead of its own sections. */
  query?: string;
  labels: { search: string; noResults: string };
  /** Rendered after the last section (the offline-download card). */
  after?: ReactNode;
}) {
  const searching = query.trim() !== "";
  const own = helpGroup(content, audience);
  const found = searching ? searchHelp(content, query) : [];
  return (
    // overflow-wrap is inherited: an unbreakable run in a (machine-
    // translated) title or paragraph wraps instead of widening the page
    // ("&QQQQ…" once made /help ~2,950 px wide in az). Code blocks keep
    // their own horizontal scroll.
    <div style={{ overflowWrap: "anywhere" }}>
      {audience === "player" && <MovedHelpAnchor moved={movedHelpAnchors(content)} />}
      <div style={{ marginBottom: 20 }}>
        <h1 className="bg-h1">{content.pageTitle}</h1>
        <p
          style={{
            color: "var(--bg-muted)",
            marginTop: 8,
            fontSize: "0.875rem",
            maxWidth: 720,
          }}
        >
          {content.pageSubtitle}
        </p>
      </div>

      <HelpSearchForm query={query} label={labels.search} />
      <AudienceNav content={content} current={searching ? undefined : audience} />

      {searching ? (
        <div role="region" aria-label={labels.search}>
          {found.length === 0 && <p style={{ fontSize: "0.875rem" }}>{labels.noResults}</p>}
          {found.map((group) => (
            <div key={group.audience} style={{ marginBottom: 32 }}>
              <h2 className="bg-h2" style={{ marginBottom: 20 }}>
                {group.title}
              </h2>
              <SectionCards sections={group.sections} origin={origin} />
            </div>
          ))}
        </div>
      ) : (
        <>
          <TableOfContents title={content.tocTitle} sections={own.sections} />
          <h2 className="bg-h2" style={{ marginBottom: 20 }}>
            {own.title}
          </h2>
          <SectionCards sections={own.sections} origin={origin} />
        </>
      )}
      {after}
    </div>
  );
}
