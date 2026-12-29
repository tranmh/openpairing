import type { LeagueGuide } from "./guide-content";

const muted = { color: "var(--bg-ink2)", lineHeight: 1.6 } as const;

/** The user guide of team leagues (docs/plans/team-leagues.md, Phase 6). */
export function LeagueGuideView({ guide, lang, translated }: { guide: LeagueGuide; lang: "de" | "en"; translated: boolean }) {
  return (
    <article lang={lang} data-testid="league-guide">
      <h1 className="bg-h2" style={{ margin: "0 0 8px" }}>
        {guide.title}
      </h1>
      {translated ? null : (
        <p role="note" style={muted} data-testid="league-guide-untranslated">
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
    </article>
  );
}
