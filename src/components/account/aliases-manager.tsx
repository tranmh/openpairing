"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";

interface Alias {
  id: string;
  normalizedName: string;
  rawNames: string[];
}

interface AliasesManagerProps {
  initialClaimed: Alias[];
}

export function AliasesManager({ initialClaimed }: AliasesManagerProps) {
  const t = useTranslations("arbiterProfile.settings");
  const router = useRouter();
  const [claimed, setClaimed] = useState<Alias[]>(initialClaimed);
  const [suggestions, setSuggestions] = useState<Alias[]>([]);
  const [rawName, setRawName] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    apiFetch<Alias[] | null>("/api/me/aliases/suggest", { errorBody: "skip" })
      .then((r) => (r.ok ? r.data : []))
      .then((d) => setSuggestions(d ?? []))
      .catch(() => setSuggestions([]));
  }, [claimed.length]);

  const claimByRaw = (name: string) => {
    startTransition(async () => {
      const res = await apiFetch<Alias>("/api/me/aliases", {
        method: "POST",
        body: { rawName: name },
        errorBody: "skip",
      });
      if (res.ok) {
        const alias = res.data;
        setClaimed((curr) =>
          curr.some((c) => c.id === alias.id) ? curr : [...curr, alias]
        );
        setRawName("");
        router.refresh();
      } else if (res.status === 409) {
        toast.error(t("aliasAlreadyClaimed"));
      } else if (res.status === 404) {
        toast.error(t("aliasNotFound"));
      } else {
        toast.error("Claim failed");
      }
    });
  };

  const claimById = (id: string) => {
    startTransition(async () => {
      const res = await apiFetch<Alias>("/api/me/aliases", {
        method: "POST",
        body: { aliasId: id },
        errorBody: "skip",
      });
      if (res.ok) {
        const alias = res.data;
        setClaimed((curr) =>
          curr.some((c) => c.id === alias.id) ? curr : [...curr, alias]
        );
        router.refresh();
      } else if (res.status === 409) {
        toast.error(t("aliasAlreadyClaimed"));
      } else {
        toast.error("Claim failed");
      }
    });
  };

  const unclaim = (id: string) => {
    startTransition(async () => {
      const res = await apiFetch(`/api/me/aliases/${id}`, { method: "DELETE", parse: "none", errorBody: "skip" });
      if (res.ok) {
        setClaimed((curr) => curr.filter((c) => c.id !== id));
        router.refresh();
      } else {
        toast.error("Remove failed");
      }
    });
  };

  return (
    <div className="bg-form-card">
      <h2>{t("aliasesHeading")}</h2>
      <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem", margin: "0 0 12px" }}>
        {t("aliasesHint")}
      </p>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: 14,
        }}
        data-testid="claimed-aliases"
      >
        {claimed.length === 0 && (
          <p style={{ color: "var(--bg-muted)", fontSize: "0.75rem", margin: 0 }}>
            {t("aliasesHint")}
          </p>
        )}
        {claimed.map((a) => (
          <span key={a.id} className="bg-tag ok" style={{ gap: 8 }}>
            <span>{a.rawNames[0] ?? a.normalizedName}</span>
            <button
              type="button"
              onClick={() => unclaim(a.id)}
              aria-label={t("unclaimAlias")}
              style={{
                background: "transparent",
                border: 0,
                color: "inherit",
                cursor: "pointer",
                fontSize: "0.75rem",
                lineHeight: 1,
                padding: 0,
              }}
            >
              ×
            </button>
          </span>
        ))}
      </div>

      <div className="bg-field" style={{ marginBottom: 14 }}>
        <label htmlFor="alias-input" className="bg-label">
          {t("addAlias")}
        </label>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            id="alias-input"
            className="bg-input"
            value={rawName}
            onChange={(e) => setRawName(e.target.value)}
            placeholder="e.g. Müller, Martin"
            data-testid="alias-input"
            style={{ flex: 1 }}
          />
          <button
            type="button"
            className="bg-btn ghost"
            onClick={() => rawName.trim() && claimByRaw(rawName.trim())}
            disabled={isPending || !rawName.trim()}
          >
            {t("claimAlias")}
          </button>
        </div>
      </div>

      <div>
        <h3
          className="bg-h3"
          style={{ margin: "0 0 10px" }}
        >
          {t("suggestionsHeading")}
        </h3>
        {suggestions.length === 0 ? (
          <p style={{ color: "var(--bg-muted)", fontSize: "0.75rem", margin: 0 }}>
            {t("noSuggestions")}
          </p>
        ) : (
          <ul
            style={{ listStyle: "none", padding: 0, margin: 0 }}
            data-testid="suggestions"
          >
            {suggestions.map((a) => (
              <li
                key={a.id}
                className="bg-stat-row"
                style={{ fontSize: "0.8125rem" }}
              >
                <span>{a.rawNames[0] ?? a.normalizedName}</span>
                <button
                  type="button"
                  className="bg-btn sm ghost"
                  onClick={() => claimById(a.id)}
                  disabled={isPending}
                >
                  {t("claimAlias")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
