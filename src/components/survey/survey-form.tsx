"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import { MAX_STARS, type Answers } from "@/lib/survey/questions";
import type { OpenSurvey } from "@/lib/survey/store";

/** The questions, once per player; every question may be left out. */
export function SurveyForm({ slugOrId, survey, keyOfMail }: { slugOrId: string; survey: OpenSurvey; keyOfMail: string | null }) {
  const t = useTranslations("survey");
  const tc = useTranslations("common");
  const [done, setDone] = useState(() => new Set(survey.players.filter((p) => p.done).map((p) => p.id)));
  const open = survey.players.filter((p) => !done.has(p.id));
  const [chosen, setChosen] = useState<string | null>(null);
  const player = open.find((p) => p.id === chosen) ?? open[0];
  const [answers, setAnswers] = useState<Answers>({});
  const [sending, setSending] = useState(false);
  const set = (id: string, value: number | string | null) =>
    setAnswers((all) => {
      const next = { ...all };
      if (value === null) delete next[id];
      else next[id] = value;
      return next;
    });
  if (!player) return <p role="status" className="bg-panel" style={{ margin: 0, padding: 16 }} data-testid="survey-done">{t("thanks")}</p>;

  const send = async () => {
    setSending(true);
    const r = await apiFetch(`/api/public/tournaments/${slugOrId}/survey`, { method: "POST", body: { playerId: player.id, ...(keyOfMail ? { key: keyOfMail } : {}), answers } }).catch(() => null);
    setSending(false);
    if (!r?.ok) return void toast.error((r && !r.ok && r.error) || tc("actionFailed"));
    setDone(new Set([...done, player.id]));
    setAnswers({});
    window.scrollTo({ top: 0 });
  };
  const radio = (id: string, value: number | null, label: string) => (
    <label key={String(value)} style={{ display: "inline-flex", gap: 8, alignItems: "center", minHeight: 32 }}>
      <input type="radio" name={`${player.id}-${id}`} checked={value === null ? answers[id] === undefined : answers[id] === value} onChange={() => set(id, value)} /> {label}
    </label>
  );
  return (
    <form className="grid grid-cols-1 gap-6" onSubmit={(e) => { e.preventDefault(); void send(); }} data-testid="survey-form">
      <p style={{ margin: 0 }}>{t("anonymous")}</p>
      {survey.players.length > 1 && (
        <label className="bg-field" style={{ maxWidth: 360 }}>
          <span className="bg-label">{t("answerFor")}</span>
          <select className="bg-select" value={player.id} onChange={(e) => { setChosen(e.target.value); setAnswers({}); }}>
            {open.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      {survey.questions.map((q) =>
        q.kind === "text" ? (
          <label key={q.id} className="bg-field">
            <span style={{ fontWeight: 600 }}>{q.text}</span>
            <textarea className="bg-textarea" rows={3} maxLength={1000} value={String(answers[q.id] ?? "")} onChange={(e) => set(q.id, e.target.value || null)} />
          </label>
        ) : (
          <fieldset key={q.id} style={{ border: 0, margin: 0, padding: 0 }}>
            <legend style={{ fontWeight: 600, marginBottom: 6 }}>{q.text}</legend>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px", flexDirection: q.kind === "choice" ? "column" : "row" }}>
              {q.kind === "stars" ? Array.from({ length: MAX_STARS }, (_, i) => radio(q.id, i + 1, t("stars", { count: i + 1 }))) : q.options.map((o, i) => radio(q.id, i, o))}
              {radio(q.id, null, t("noAnswer"))}
            </div>
          </fieldset>
        ),
      )}
      <button type="submit" className="bg-btn" disabled={sending} data-testid="survey-send">{t("send")}</button>
    </form>
  );
}
