"use client";

import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import {
  addMatch,
  canMoveMatch,
  editorProblem,
  moveMatch,
  placedIds,
  removeMatch,
  setSide,
  type EditorMatch,
} from "./match-editor-logic";
import type { MatchParticipant } from "./match-editor-api";

const BYE = "__bye__";

/**
 * The match editor of a round made by hand (docs/plans/arbiter-flexibility.md,
 * Phase 2): one line per match — `kind` "team": home team vs away team (the
 * team pairing editor of TeamPairingsView), "player": a knockout match
 * (KnockoutView). The away side may be a bye. Lines can be added, removed and
 * moved; in a knockout bracket the order is the bracket order (match 1 meets
 * match 2 in the next round). Someone already placed is not offered again.
 * In a round under way a match with a result is locked (`EditorMatch.locked`):
 * shown, but not changed, moved or removed.
 */
export function MatchListEditor({
  kind,
  participants,
  matches,
  onChange,
  saving,
  onSave,
  onCancel,
  knockout = false,
  notice,
}: {
  kind: "team" | "player";
  participants: readonly MatchParticipant[];
  matches: readonly EditorMatch[];
  onChange: (matches: EditorMatch[]) => void;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  knockout?: boolean;
  /**
   * A note above the list (team leagues: which edits keep a match's date,
   * venue, remarks and postponement requests — Phase 3 review finding 5).
   */
  notice?: string;
}) {
  const t = useTranslations("pairing");
  const problem = editorProblem(matches);
  const sideLabel = (side: "home" | "away") =>
    kind === "team" ? t(side === "home" ? "teamEditor.home" : "teamEditor.away") : t(side === "home" ? "teamEditor.playerA" : "teamEditor.playerB");

  function options(index: number, side: "home" | "away") {
    const taken = placedIds(matches, index);
    const own = matches[index];
    const other = side === "home" ? own.away : own.home;
    return participants.filter((p) => !taken.has(p.id) && p.id !== other);
  }

  return (
    <section
      className="bg-form-card"
      aria-labelledby="match-editor-title"
      data-testid="match-editor"
      style={{ marginBottom: 0 }}
    >
      <h3 id="match-editor-title" className="bg-h3" style={{ marginBottom: 6 }}>
        {kind === "team" ? t("teamEditor.title") : t("teamEditor.titlePlayers")}
      </h3>
      {knockout && (
        <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginBottom: 8 }}>{t("teamEditor.bracketOrderHint")}</p>
      )}
      {notice && (
        <p role="note" data-testid="match-editor-notice" style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginBottom: 8 }}>
          {notice}
        </p>
      )}
      {matches.some((m) => m.locked) && (
        <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginBottom: 8 }} data-testid="match-editor-locked-hint">
          {t("editLockedHint")}
        </p>
      )}
      {matches.length === 0 && (
        <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }} data-testid="match-editor-empty">
          {t("teamEditor.empty")}
        </p>
      )}
      <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
        {matches.map((m, index) => (
          <li
            key={m.key}
            data-testid={`match-editor-row-${index}`}
            style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}
          >
            <span style={{ minWidth: 70, fontSize: "0.75rem", color: "var(--bg-muted)" }}>
              {t("teamEditor.matchLabel", { index: index + 1 })}
            </span>
            {(["home", "away"] as const).map((side) => {
              const value = side === "home" ? m.home : m.away;
              return (
                <label key={side} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: "0.8125rem" }}>
                  <span className="sr-only">
                    {sideLabel(side)} — {t("teamEditor.matchLabel", { index: index + 1 })}
                  </span>
                  <select
                    className="bg-select"
                    style={{ width: "auto", minWidth: 160, padding: "4px 8px" }}
                    data-testid={`match-editor-${side}-${index}`}
                    disabled={m.locked}
                    value={value ?? (side === "away" ? BYE : "")}
                    onChange={(e) => {
                      const v = e.target.value;
                      onChange(setSide(matches, index, side, v === "" || v === BYE ? null : v));
                    }}
                  >
                    {side === "home" ? (
                      <option value="">{t("teamEditor.choose", { side: sideLabel("home") })}</option>
                    ) : (
                      <option value={BYE}>{t("teamEditor.bye")}</option>
                    )}
                    {value && !options(index, side).some((p) => p.id === value) && (
                      <option value={value}>{participants.find((p) => p.id === value)?.name ?? value}</option>
                    )}
                    {options(index, side).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.withdrawn ? `${p.name} (${t("teamEditor.withdrawn")})` : p.name}
                      </option>
                    ))}
                  </select>
                  {side === "home" && <span aria-hidden="true">–</span>}
                </label>
              );
            })}
            <span style={{ display: "inline-flex", gap: 4 }}>
              <button
                type="button"
                className="bg-btn ghost sm"
                onClick={() => onChange(moveMatch(matches, index, -1))}
                disabled={!canMoveMatch(matches, index, -1)}
                aria-label={t("teamEditor.moveUp", { index: index + 1 })}
              >
                ↑
              </button>
              <button
                type="button"
                className="bg-btn ghost sm"
                onClick={() => onChange(moveMatch(matches, index, 1))}
                disabled={!canMoveMatch(matches, index, 1)}
                aria-label={t("teamEditor.moveDown", { index: index + 1 })}
              >
                ↓
              </button>
              <button
                type="button"
                className="bg-btn ghost sm"
                onClick={() => onChange(removeMatch(matches, index))}
                disabled={m.locked}
                aria-label={t("teamEditor.remove", { index: index + 1 })}
              >
                ×
              </button>
            </span>
            {m.locked && (
              <span
                style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: "0.75rem", color: "var(--bg-muted)" }}
                data-testid={`match-editor-locked-${index}`}
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                {t("lockedGame")}
              </span>
            )}
          </li>
        ))}
      </ol>
      {problem && matches.length > 0 && (
        <p role="status" style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginTop: 8 }}>
          {problem === "incompleteMatch" ? t("teamEditor.incompleteMatch") : t("teamEditor.duplicateEntry")}
        </p>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
        <button type="button" className="bg-btn ghost sm" onClick={() => onChange(addMatch(matches))} data-testid="match-editor-add">
          {t("teamEditor.addMatch")}
        </button>
        <button
          type="button"
          className="bg-btn acc sm"
          onClick={onSave}
          disabled={saving || problem !== null}
          data-testid="match-editor-save"
        >
          {saving ? t("teamEditor.saving") : t("teamEditor.save")}
        </button>
        <button type="button" className="bg-btn ghost sm" onClick={onCancel} disabled={saving}>
          {t("teamEditor.cancel")}
        </button>
      </div>
    </section>
  );
}
