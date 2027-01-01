"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { FollowUpView } from "@/lib/follow-up/load";
import { groupLetters } from "@/lib/stages/groups";
import { SWISS_GROUP_MODES, assignSwissGroups, swissGroupProblems, type SwissGroupMode } from "@/lib/swiss-groups/assign";

const MAX_GROUPS = 26;
const NOTE = { fontSize: "0.8125rem", borderInlineStart: "3px solid var(--bg-warn)", padding: "4px 10px", margin: "8px 0" };

export interface SwissGroupsInput {
  count: number;
  mode: SwissGroupMode;
  members?: Record<string, number>;
}

/** A Swiss in groups: how many, how the players are split, and who would be where. Moving a player makes the split one by hand. */
export function SwissGroups({
  setting,
  working,
  onSave,
}: {
  setting: NonNullable<FollowUpView["groupSetting"]> & { swiss: NonNullable<NonNullable<FollowUpView["groupSetting"]>["swiss"]> };
  working: boolean;
  onSave: (input: SwissGroupsInput) => Promise<boolean>;
}) {
  const t = useTranslations("followUp");
  const tc = useTranslations("common");
  const { field, rounds } = setting.swiss;
  const [text, setText] = useState(String(setting.count));
  const [mode, setMode] = useState<SwissGroupMode>(setting.swiss.mode);
  const [hand, setHand] = useState<Record<string, number | null> | null>(null);
  const count = Number(text);
  const valid = Number.isInteger(count) && count >= 1 && count <= MAX_GROUPS;
  const grouped = valid && count > 1;

  const assigned = useMemo(() => {
    if (!grouped) return new Map<string, number | null>();
    const ruled = assignSwissGroups(field, { count, mode });
    if (mode !== "MANUAL" || !hand) return ruled;
    return new Map([...ruled].map(([id, g]) => [id, id in hand ? (hand[id] !== null && hand[id] < count ? hand[id] : null) : g]));
  }, [grouped, field, count, mode, hand]);
  const problems = swissGroupProblems(assigned, grouped ? count : 0, rounds);
  const name = (g: number) => `${tc("group")} ${groupLetters(g)}`;
  const columns: (number | null)[] = grouped ? [...Array.from({ length: count }, (_, g) => g), ...(problems.open.length > 0 ? [null] : [])] : [];
  const dirty = count !== setting.count || (grouped && (mode !== setting.swiss.mode || hand !== null));

  function choose(next: SwissGroupMode) {
    // By hand starts from the groups on show.
    setHand(next === "MANUAL" && mode !== "MANUAL" ? Object.fromEntries(assigned) : null);
    setMode(next);
  }
  function move(id: string, to: number | null) {
    setHand({ ...Object.fromEntries(assigned), [id]: to });
    setMode("MANUAL");
  }
  async function save() {
    const members = Object.fromEntries([...assigned].flatMap(([id, g]) => (g === null ? [] : [[id, g]])));
    if (await onSave({ count, mode, ...(grouped && mode === "MANUAL" ? { members } : {}) })) setHand(null);
  }

  return (
    <section className="bg-panel" style={{ padding: "14px 16px" }} data-testid="swiss-groups">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "end" }}>
        <div>
          <label htmlFor="group-count" style={{ fontWeight: 600, display: "block", marginBottom: 6 }}>{t("groupCount")}</label>
          <input id="group-count" type="number" className="bg-input" style={{ width: 90 }} min={1} max={MAX_GROUPS} value={text} disabled={!setting.editable} onChange={(e) => setText(e.target.value)} />
        </div>
        {grouped && setting.editable && (
          <div>
            <label htmlFor="group-mode" style={{ fontWeight: 600, display: "block", marginBottom: 6 }}>{t("groupMode")}</label>
            <select id="group-mode" className="bg-select" value={mode} onChange={(e) => choose(e.target.value as SwissGroupMode)}>
              {SWISS_GROUP_MODES.map((m) => <option key={m} value={m}>{t(`groupModes.${m}`)}</option>)}
            </select>
          </div>
        )}
        {setting.editable && (
          <button type="button" className="bg-btn primary sm" disabled={working || !valid || !dirty} onClick={() => void save()}>{tc("save")}</button>
        )}
      </div>
      {grouped && setting.editable && (
        <>
          <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", margin: "10px 0" }}>{t("swissGroupsHint")}</p>
          {problems.open.length > 0 && <p role="alert" style={NOTE}>{t("groupOpen", { count: problems.open.length })}</p>}
          {problems.tooSmall.length > 0 && field.length > 0 && <p role="alert" style={NOTE}>{t("groupTooSmall", { groups: problems.tooSmall.map(name).join(", ") })}</p>}
          {problems.tooFewForRounds.length > 0 && <p role="alert" style={NOTE}>{t("groupTooFewForRounds", { groups: problems.tooFewForRounds.map(name).join(", "), rounds })}</p>}
          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))" }}>
            {columns.map((g) => {
              const here = field.filter((p) => assigned.get(p.id) === g);
              const average = here.length > 0 ? Math.round(here.reduce((sum, p) => sum + p.rating, 0) / here.length) : 0;
              return (
                <div key={g ?? "open"} data-testid="swiss-group">
                  <h3 style={{ fontSize: "0.9375rem", fontWeight: 600, margin: "0 0 4px" }}>
                    {g === null ? t("withoutGroup") : name(g)} ({here.length}){average > 0 && <span style={{ fontWeight: 400, color: "var(--bg-muted)" }}> · Ø {average}</span>}
                  </h3>
                  <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
                    {here.map((p) => (
                      <li key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", borderBottom: "1px solid var(--bg-rule)" }}>
                        <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{p.name}</span>
                        <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--bg-muted)" }}>{p.rating || "–"}</span>
                        <select className="bg-select" aria-label={`${tc("group")}: ${p.name}`} value={g ?? ""} disabled={working} onChange={(e) => move(p.id, e.target.value === "" ? null : Number(e.target.value))}>
                          {g === null && <option value="">–</option>}
                          {Array.from({ length: count }, (_, i) => <option key={i} value={i}>{groupLetters(i)}</option>)}
                        </select>
                      </li>
                    ))}
                  </ol>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
