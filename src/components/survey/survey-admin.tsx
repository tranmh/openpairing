"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useFormat } from "@/i18n/use-format";
import { apiFetch } from "@/lib/client/api-fetch";
import { MIN_ANSWERS, QUESTION_KINDS, questionsSchema, type Question, type QuestionResult } from "@/lib/survey/questions";
import type { ArbiterSurvey } from "@/lib/survey/store";

const TEMPLATE = [["stars", "overall"], ["stars", "organisation"], ["stars", "venue"], ["choice", "again"], ["text", "remarks"]] as const;
/** A question while it is edited: its choices as lines. */
interface Row { id: string; kind: Question["kind"]; text: string; options: string }

const toRow = (q: Question): Row => ({ id: q.id, kind: q.kind, text: q.text, options: q.kind === "choice" ? q.options.join("\n") : "" });
const toQuestion = (r: Row) => ({ id: r.id, kind: r.kind, text: r.text, ...(r.kind === "choice" ? { options: r.options.split("\n").map((o) => o.trim()).filter(Boolean) } : {}) });
const newId = (rows: readonly Row[]) => `q${Math.max(0, ...rows.map((r) => Number(r.id.slice(1)) || 0)) + 1}`;

/** The survey for the arbiter: the questions until the first answer, then the results. */
export function SurveyAdmin({ tournamentId, initial, completed }: { tournamentId: string; initial: ArbiterSurvey | null; completed: boolean }) {
  const t = useTranslations("survey");
  const tc = useTranslations("common");
  const [survey, setSurvey] = useState(initial);
  const [rows, setRows] = useState<Row[]>(initial?.questions.map(toRow) ?? []);
  const [busy, setBusy] = useState(false);
  const fixed = (survey?.answers ?? 0) > 0;
  const parsed = questionsSchema.safeParse(rows.map(toQuestion));
  const changed = JSON.stringify(rows) !== JSON.stringify(survey?.questions.map(toRow) ?? []);
  const edit = (id: string, part: Partial<Row>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...part } : r)));
  const move = (i: number, by: number) => {
    const next = [...rows];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setRows(next);
  };
  const run = async <T,>(request: () => Promise<{ ok: true; data: T } | { ok: false; error?: string }>, then: (data: T) => void) => {
    setBusy(true);
    const r = await request().catch(() => null);
    setBusy(false);
    if (r?.ok) then(r.data);
    else toast.error((r && !r.ok && r.error) || tc("actionFailed"));
  };
  const url = `/api/tournaments/${tournamentId}/survey`;
  return (
    <div className="grid grid-cols-1 gap-8">
      <section className="grid grid-cols-1 gap-4">
        <h3 className="bg-h3" style={{ margin: 0 }}>{t("questions")}</h3>
        {fixed && <p style={{ margin: 0 }}>{t("fixed")}</p>}
        {!fixed && rows.length === 0 && <p style={{ margin: 0 }}>{t("empty")}</p>}
        <ol style={{ margin: 0, padding: 0, listStyle: "none" }} className="grid grid-cols-1 gap-3">
          {rows.map((r, i) => (
            <li key={r.id} className="bg-panel" style={{ padding: 12 }} data-testid="survey-question">
              {fixed ? <span>{i + 1}. {r.text}</span> : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
                  <label className="bg-field" style={{ flex: "1 1 260px" }}>
                    <span className="bg-label">{t("questionNumber", { number: i + 1 })}</span>
                    <input className="bg-input" maxLength={200} value={r.text} onChange={(e) => edit(r.id, { text: e.target.value })} />
                  </label>
                  <label className="bg-field">
                    <span className="bg-label">{t("kindLabel")}</span>
                    <select className="bg-select" value={r.kind} onChange={(e) => edit(r.id, { kind: e.target.value as Row["kind"] })}>
                      {QUESTION_KINDS.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
                    </select>
                  </label>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" className="bg-btn ghost sm" aria-label={t("up", { number: i + 1 })} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                    <button type="button" className="bg-btn ghost sm" aria-label={t("down", { number: i + 1 })} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>↓</button>
                    <button type="button" className="bg-btn ghost sm" aria-label={t("removeQuestion", { number: i + 1 })} onClick={() => setRows(rows.filter((x) => x.id !== r.id))}>{tc("delete")}</button>
                  </div>
                  {r.kind === "choice" && (
                    <label className="bg-field" style={{ flex: "1 1 100%" }}>
                      <span className="bg-label">{t("options")}</span>
                      <textarea className="bg-textarea" rows={3} value={r.options} onChange={(e) => edit(r.id, { options: e.target.value })} />
                    </label>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
        {!fixed && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {rows.length === 0 && <button type="button" className="bg-btn" onClick={() => setRows(TEMPLATE.map(([kind, key], i) => ({ id: `q${i + 1}`, kind, text: t(`template.${key}`), options: kind === "choice" ? [t("template.yes"), t("template.maybe"), t("template.no")].join("\n") : "" })))} data-testid="survey-template">{t("useTemplate")}</button>}
            <button type="button" className="bg-btn ghost" disabled={rows.length >= 20} onClick={() => setRows([...rows, { id: newId(rows), kind: "stars", text: "", options: "" }])}>{t("addQuestion")}</button>
            <button type="button" className="bg-btn" disabled={busy || !parsed.success || !changed} onClick={() => parsed.success && void run(() => apiFetch<{ survey: ArbiterSurvey }>(url, { method: "PUT", body: { questions: parsed.data } }), (d) => { setSurvey(d.survey); setRows(d.survey.questions.map(toRow)); toast.success(t("saved")); })} data-testid="survey-save">{tc("save")}</button>
          </div>
        )}
        {!fixed && rows.length > 0 && !parsed.success && <p style={{ margin: 0, fontSize: "0.8125rem" }}>{t("incomplete")}</p>}
      </section>
      {survey && (
        <>
          <section className="grid grid-cols-1 gap-2">
            <h3 className="bg-h3" style={{ margin: 0 }}>{t("sendTitle")}</h3>
            <p style={{ margin: 0 }}>{t("sendNote")}</p>
            <button type="button" className="bg-btn ghost justify-self-start" disabled={busy || !completed || changed} onClick={() => void run(() => apiFetch<{ sent: number; skipped: number; failed: number }>(`${url}/send`, { method: "POST" }), (d) => toast.info(t("sentCount", d)))} data-testid="survey-mail">{t("sendNow")}</button>
            {!completed && <p style={{ margin: 0, fontSize: "0.8125rem" }}>{t("notOver")}</p>}
          </section>
          <section className="grid grid-cols-1 gap-4" data-testid="survey-results">
            <h3 className="bg-h3" style={{ margin: 0 }}>{t("results")}</h3>
            <p style={{ margin: 0 }}>{t("answersCount", { count: survey.answers })}</p>
            {survey.results ? (
              <>
                <a className="bg-btn ghost sm" href={`${url}/export`} download>{t("export")}</a>
                {survey.results.map((r) => <Result key={r.id} result={r} />)}
              </>
            ) : <p style={{ margin: 0 }}>{t("tooFew", { min: MIN_ANSWERS })}</p>}
          </section>
        </>
      )}
    </div>
  );
}

function Result({ result: r }: { result: QuestionResult }) {
  const t = useTranslations("survey");
  const format = useFormat();
  return (
    <div className="bg-panel" style={{ padding: 14 }}>
      <h4 style={{ margin: "0 0 4px", fontWeight: 600 }}>{r.text}</h4>
      <p style={{ margin: "0 0 8px", fontSize: "0.8125rem" }}>
        {t("answered", { count: r.answered })}
        {r.kind === "stars" && r.average !== null && <> · {t("average")}: <strong>{format.number(Math.round(r.average * 10) / 10)}</strong></>}
      </p>
      {r.kind === "text" ? (
        <ul style={{ margin: 0, paddingInlineStart: 20 }}>{r.texts.map((x, i) => <li key={i} style={{ overflowWrap: "anywhere" }}>{x}</li>)}</ul>
      ) : (
        <table style={{ width: "100%", maxWidth: 560 }}>
          <tbody>
            {r.counts.map((n, i) => (
              <tr key={i}>
                <th scope="row" style={{ textAlign: "start", fontWeight: 400, paddingInlineEnd: 12, width: "40%" }}>{r.kind === "stars" ? t("stars", { count: i + 1 }) : r.options[i]}</th>
                <td aria-hidden="true"><div style={{ height: 14, width: `${r.answered ? (n / r.answered) * 100 : 0}%`, background: "var(--bg-accent)", minWidth: n ? 2 : 0 }} /></td>
                <td style={{ textAlign: "end", width: 90 }}>{n} ({format.number(r.answered ? Math.round((n / r.answered) * 100) : 0)} %)</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
