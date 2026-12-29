import type { ReactNode } from "react";
import { CopyableCode } from "@/components/ui/copyable-code";
import { resolveHelpCode, type HelpContent, type HelpSection } from "./content";

interface TocColumn {
  title: string;
  sections: HelpSection[];
}

function TableOfContents({
  title,
  columns,
}: {
  title: string;
  columns: TocColumn[];
}) {
  return (
    <nav
      style={{
        background: "var(--bg-surface)",
        border: "1px solid var(--bg-rule)",
        padding: 18,
        marginBottom: 32,
      }}
    >
      <h2 className="bg-h3" style={{ marginBottom: 12 }}>
        {title}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {columns.map((column) => (
          <div key={column.title} style={{ minWidth: 0 }}>
            <div
              className="bg-label"
              style={{ marginBottom: 8 }}
            >
              {column.title}
            </div>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              {column.sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    style={{
                      color: "var(--bg-accent)",
                      fontSize: 13,
                      textDecoration: "none",
                    }}
                    className="hover:underline"
                  >
                    {section.icon} {section.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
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
              fontSize: 18,
              fontWeight: 600,
              letterSpacing: "-.01em",
            }}
          >
            {section.icon} {section.title}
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
                      fontSize: 10,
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
                      fontSize: 15,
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
                      fontSize: 13,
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
                        fontSize: 13,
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

function SectionDivider() {
  return (
    <div
      aria-hidden="true"
      style={{
        height: 1,
        background: "var(--bg-rule)",
        margin: "32px 0",
      }}
    />
  );
}

export function HelpPage({
  content,
  origin,
  after,
}: {
  content: HelpContent;
  /** Server base URL substituted for `{origin}` in code snippets. */
  origin: string;
  /** Rendered after the last section (the offline-download card). */
  after?: ReactNode;
}) {
  return (
    // overflow-wrap is inherited: an unbreakable run in a (machine-
    // translated) title or paragraph wraps instead of widening the page
    // ("&QQQQ…" once made /help ~2,950 px wide in az). Code blocks keep
    // their own horizontal scroll.
    <div style={{ overflowWrap: "anywhere" }}>
      <div style={{ marginBottom: 28 }}>
        <h1 className="bg-h1">{content.pageTitle}</h1>
        <p
          style={{
            color: "var(--bg-muted)",
            marginTop: 8,
            fontSize: 14,
            maxWidth: 720,
          }}
        >
          {content.pageSubtitle}
        </p>
      </div>

      <TableOfContents
        title={content.tocTitle}
        columns={[
          { title: content.playerSectionTitle, sections: content.playerSection },
          { title: content.arbiterSectionTitle, sections: content.arbiterSection },
          { title: content.adminSectionTitle, sections: content.adminSection },
          { title: content.developerSectionTitle, sections: content.developerSection },
        ]}
      />

      <div>
        <h2 className="bg-h2" style={{ marginBottom: 20 }}>
          {content.playerSectionTitle}
        </h2>
        <SectionCards sections={content.playerSection} origin={origin} />
      </div>

      <SectionDivider />

      <div>
        <h2 className="bg-h2" style={{ marginBottom: 20 }}>
          {content.arbiterSectionTitle}
        </h2>
        <SectionCards sections={content.arbiterSection} origin={origin} />
      </div>

      <SectionDivider />

      <div>
        <h2 className="bg-h2" style={{ marginBottom: 20 }}>
          {content.adminSectionTitle}
        </h2>
        <SectionCards sections={content.adminSection} origin={origin} />
      </div>

      <SectionDivider />

      <div>
        <h2 className="bg-h2" style={{ marginBottom: 20 }}>
          {content.developerSectionTitle}
        </h2>
        <SectionCards sections={content.developerSection} origin={origin} />
      </div>
      {after}
    </div>
  );
}
