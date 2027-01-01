import { LAUNCHER_EXIT_CODES } from "@/lib/offline/launcher-exit-codes";
import { JAVAFO_CREDIT, JAVAFO_URL } from "@/components/offline/download-page";
import type { OfflineGuide } from "./guide-content";

const muted = { color: "var(--bg-ink2)", lineHeight: 1.6 } as const;
const cell = { padding: "6px 8px", borderTop: "1px solid var(--bg-line, #e5e5e5)", verticalAlign: "top" as const, textAlign: "start" as const };

/**
 * The user guide of the offline version (docs/plans/offline-single-binary.md,
 * Phase 5 F). The exit codes are the launcher's own table
 * (`LAUNCHER_EXIT_CODES`), in the guide's language — never retyped.
 */
export function OfflineGuideView({ guide, lang, translated }: { guide: OfflineGuide; lang: "de" | "en"; translated: boolean }) {
  return (
    <article lang={lang} data-testid="offline-guide">
      <h1 className="bg-h2" style={{ margin: "0 0 8px" }}>
        {guide.title}
      </h1>
      {translated ? null : (
        <p role="note" style={muted} data-testid="offline-guide-untranslated">
          {guide.untranslatedNote}
        </p>
      )}
      <p style={muted}>{guide.intro}</p>
      <nav aria-label={guide.title} style={{ margin: "16px 0" }}>
        <ul style={{ paddingInlineStart: 18, lineHeight: 1.8 }}>
          {guide.sections.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="hover:underline" style={{ color: "var(--bg-accent)" }}>
                {s.title}
              </a>
            </li>
          ))}
          <li>
            <a href="#exit-codes" className="hover:underline" style={{ color: "var(--bg-accent)" }}>
              {guide.exitCodesTitle}
            </a>
          </li>
        </ul>
      </nav>
      {guide.sections.map((s) => (
        <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="bg-form-card" style={{ marginTop: 16 }}>
          <h2 id={`${s.id}-h`} className="bg-h3" style={{ margin: "0 0 8px" }}>
            {s.title}
          </h2>
          {s.paragraphs.map((p, i) => (
            <p key={i} style={{ ...muted, margin: "0 0 8px" }}>
              {p}
            </p>
          ))}
        </section>
      ))}
      <section id="exit-codes" aria-labelledby="exit-codes-h" className="bg-form-card" style={{ marginTop: 16 }}>
        <h2 id="exit-codes-h" className="bg-h3" style={{ margin: "0 0 8px" }}>
          {guide.exitCodesTitle}
        </h2>
        <p style={muted}>{guide.exitCodesIntro}</p>
        <div style={{ overflowX: "auto" }}>
          <table data-testid="offline-guide-exit-codes" style={{ borderCollapse: "collapse", width: "100%", fontSize: "0.875rem" }}>
            <thead>
              <tr>
                <th scope="col" style={cell}>{guide.exitCodeColumns.code}</th>
                <th scope="col" style={cell}>{guide.exitCodeColumns.meaning}</th>
                <th scope="col" style={cell}>{guide.exitCodeColumns.cause}</th>
                <th scope="col" style={cell}>{guide.exitCodeColumns.action}</th>
              </tr>
            </thead>
            <tbody>
              {LAUNCHER_EXIT_CODES.map((e) => (
                <tr key={e.code} data-exit-code={e.code}>
                  <th scope="row" style={cell}>{e.code}</th>
                  <td style={cell}>{e[lang].short}</td>
                  <td style={cell}>{e[lang].cause}</td>
                  <td style={cell}>{e[lang].action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section id="third-party" aria-labelledby="third-party-h" className="bg-form-card" style={{ marginTop: 16 }}>
        <h2 id="third-party-h" className="bg-h3" style={{ margin: "0 0 8px" }}>
          {guide.thirdPartyTitle}
        </h2>
        <p style={muted}>{guide.thirdPartyText}</p>
        <p style={muted}>
          <a href={JAVAFO_URL} className="hover:underline" style={{ color: "var(--bg-accent)" }} data-testid="offline-guide-javafo">
            {JAVAFO_CREDIT}
          </a>
        </p>
      </section>
    </article>
  );
}
