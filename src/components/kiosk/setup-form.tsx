"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  DEFAULT_KIOSK_CONFIG,
  type KioskConfig,
  type KioskView,
} from "@/lib/kiosk/parse-config";
import { buildKioskUrl } from "@/lib/kiosk/url-builder";

const BUILTIN_TOKENS = [
  "standings",
  "pairings",
  "latest",
  "crosstable",
  "team-standings",
  "ko-bracket",
  "games",
  "matchday",
] as const;

type BuiltinToken = (typeof BUILTIN_TOKENS)[number];

const CHECKBOX_ROW: React.CSSProperties = {
  display: "flex",
  gap: 10,
  alignItems: "center",
  padding: "6px 0",
  fontSize: "0.875rem",
};

export function KioskSetupForm({
  kioskBasePath,
  supportedBuiltins,
  isTeamTournament,
}: {
  kioskBasePath: string;
  supportedBuiltins: string[];
  isTeamTournament: boolean;
}) {
  const t = useTranslations("kiosk");
  const [selected, setSelected] = useState<Set<BuiltinToken>>(
    () => new Set(["standings", "pairings", "latest"] as BuiltinToken[]),
  );
  const [externals, setExternals] = useState<string[]>([]);
  const [externalDraft, setExternalDraft] = useState("");
  const [rotate, setRotate] = useState(true);
  const [intervalSeconds, setIntervalSeconds] = useState(30);
  const [showHeader, setShowHeader] = useState(true);
  const [submit, setSubmit] = useState(false);
  const [title, setTitle] = useState("");

  const config: KioskConfig = useMemo(() => {
    const views: KioskView[] = [];
    for (const token of BUILTIN_TOKENS) {
      if (!supportedBuiltins.includes(token)) continue;
      if (selected.has(token)) views.push({ kind: "builtin", token });
    }
    for (const url of externals) {
      views.push({ kind: "external", url });
    }
    return {
      views: views.length > 0 ? views : DEFAULT_KIOSK_CONFIG.views,
      rotate,
      interval: intervalSeconds,
      title: title.trim() || null,
      submit: submit && !isTeamTournament,
      showHeader,
    };
  }, [
    selected,
    externals,
    rotate,
    intervalSeconds,
    showHeader,
    submit,
    title,
    supportedBuiltins,
    isTeamTournament,
  ]);

  const url = buildKioskUrl(kioskBasePath, config);

  const toggleBuiltin = (token: BuiltinToken) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(token)) next.delete(token);
      else next.add(token);
      return next;
    });
  };

  const addExternal = () => {
    const v = externalDraft.trim();
    if (!v) return;
    try {
      const u = new URL(v);
      if (u.protocol !== "http:" && u.protocol !== "https:") return;
    } catch {
      return;
    }
    setExternals((e) => [...e, v]);
    setExternalDraft("");
  };

  const removeExternal = (i: number) => {
    setExternals((e) => e.filter((_, idx) => idx !== i));
  };

  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      data-testid="kiosk-setup-form"
    >
      <div className="bg-form-card">
        <h2>{t("setupViews")}</h2>
        <div className="bg-grid-2">
          {BUILTIN_TOKENS.filter((tok) => supportedBuiltins.includes(tok)).map(
            (tok) => (
              <label key={tok} style={CHECKBOX_ROW}>
                <input
                  type="checkbox"
                  checked={selected.has(tok)}
                  onChange={() => toggleBuiltin(tok)}
                />
                {t(viewLabelKey(tok))}
              </label>
            ),
          )}
        </div>
      </div>

      <div className="bg-form-card">
        <h2>{t("externalUrls")}</h2>
        <p style={{ color: "var(--bg-muted)", fontSize: "0.75rem", margin: "0 0 10px" }}>
          {t("externalUrlsHelp")}
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            type="url"
            value={externalDraft}
            onChange={(e) => setExternalDraft(e.target.value)}
            placeholder="https://..."
            className="bg-input"
            style={{ flex: 1 }}
          />
          <button
            type="button"
            onClick={addExternal}
            className="bg-btn ghost"
          >
            {t("add")}
          </button>
        </div>
        {externals.length > 0 && (
          <ul
            style={{
              listStyle: "none",
              margin: "10px 0 0",
              padding: 0,
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            {externals.map((u, i) => (
              <li
                key={i}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  background: "var(--bg-bg2)",
                  border: "1px solid var(--bg-rule)",
                  padding: "6px 12px",
                  fontSize: "0.8125rem",
                }}
              >
                <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
                  {u}
                </span>
                <button
                  type="button"
                  onClick={() => removeExternal(i)}
                  aria-label={t("remove")}
                  className="bg-btn link"
                  style={{ color: "var(--bg-muted)" }}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bg-form-card">
        <h2>{t("setupBehavior")}</h2>
        <label style={{ ...CHECKBOX_ROW, marginBottom: 4 }}>
          <input
            type="checkbox"
            checked={rotate}
            onChange={(e) => setRotate(e.target.checked)}
          />
          {t("autoRotate")}
        </label>
        <div className="bg-grid-2" style={{ marginTop: 8 }}>
          <div className="bg-field">
            <label className="bg-label">{t("intervalSeconds")}</label>
            <input
              type="number"
              min={5}
              max={600}
              value={intervalSeconds}
              onChange={(e) =>
                setIntervalSeconds(Number(e.target.value) || 30)
              }
              className="bg-input"
            />
          </div>
          <div className="bg-field">
            <label className="bg-label">{t("titleLabel")}</label>
            <input
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="bg-input"
              placeholder=""
            />
          </div>
        </div>
        <label style={{ ...CHECKBOX_ROW, marginTop: 8 }}>
          <input
            type="checkbox"
            checked={showHeader}
            onChange={(e) => setShowHeader(e.target.checked)}
          />
          {t("showHeader")}
        </label>
        <label style={{ ...CHECKBOX_ROW, marginTop: 4 }}>
          <input
            type="checkbox"
            checked={submit}
            disabled={isTeamTournament}
            onChange={(e) => setSubmit(e.target.checked)}
          />
          {t("allowSubmit")}
          {isTeamTournament && (
            <span style={{ color: "var(--bg-muted)", fontSize: "0.75rem" }}>
              ({t("submitNotAvailableForTeam")})
            </span>
          )}
        </label>
      </div>

      <label className="bg-label" style={{ marginTop: 18 }}>
        {t("urlPreview")}
      </label>
      <input
        data-testid="kiosk-setup-url"
        readOnly
        value={url}
        className="bg-input mono"
      />
      <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="bg-btn acc"
        >
          {t("launchKiosk")}
        </a>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(window.location.origin + url);
          }}
          className="bg-btn ghost"
        >
          {t("copyUrl")}
        </button>
      </div>
    </form>
  );
}

function viewLabelKey(token: BuiltinToken): string {
  switch (token) {
    case "standings":
      return "viewStandings";
    case "pairings":
      return "viewPairings";
    case "latest":
      return "viewLatest";
    case "crosstable":
      return "viewCrosstable";
    case "team-standings":
      return "viewTeamStandings";
    case "ko-bracket":
      return "viewKoBracket";
    case "games":
      return "viewGames";
    case "matchday":
      return "viewMatchDay";
  }
}
