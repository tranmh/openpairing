"use client";

import { useEffect, useMemo, useState, useId } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { KioskPairingsSnapshot } from "@/lib/kiosk/snapshots";
import { apiFetch } from "@/lib/client/api-fetch";

type ActivePairing = {
  pairingId: string;
  boardNumber: number;
  whitePlayer: { id: string; name: string };
  blackPlayer: { id: string; name: string };
  round: number;
};

type DialogState =
  | { step: "loading"; loadError: false }
  | { step: "loading"; loadError: true }
  | { step: "search"; loadError: boolean }
  | { step: "pickResult"; pairing: ActivePairing; playerId: string }
  | { step: "submitting"; pairing: ActivePairing; playerId: string }
  | { step: "done" };

export function KioskResultSubmitDialog({
  slugOrId,
  open,
  onClose,
}: {
  slugOrId: string;
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;
  // Re-mount inner content per opening so state always starts fresh
  // without needing in-effect setState resets.
  return (
    <KioskResultSubmitDialogContent slugOrId={slugOrId} onClose={onClose} />
  );
}

function KioskResultSubmitDialogContent({
  slugOrId,
  onClose,
}: {
  slugOrId: string;
  onClose: () => void;
}) {
  const t = useTranslations("kiosk");
  const titleId = useId();
  const [pairings, setPairings] = useState<ActivePairing[]>([]);
  const [state, setState] = useState<DialogState>({
    step: "loading",
    loadError: false,
  });
  const [search, setSearch] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    // No ok check (as before): any status's JSON body is used as the snapshot,
    // and a non-JSON body rejects into the catch below.
    apiFetch<KioskPairingsSnapshot, KioskPairingsSnapshot>(`/api/public/tournaments/${slugOrId}/snapshot/pairings`, {
      cache: "no-store",
      signal: ctrl.signal,
      errorBody: "strict",
    })
      .then((r) => (r.ok ? r.data : r.body))
      .then((snap) => {
        const playable = extractPlayablePairings(snap);
        setPairings(playable);
        setState({ step: "search", loadError: false });
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setState({ step: "search", loadError: true });
      });
    return () => ctrl.abort();
  }, [slugOrId]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  const candidates = useMemo(() => {
    const players: { id: string; name: string; pairing: ActivePairing }[] = [];
    const seen = new Set<string>();
    for (const p of pairings) {
      if (!seen.has(p.whitePlayer.id)) {
        players.push({ ...p.whitePlayer, pairing: p });
        seen.add(p.whitePlayer.id);
      }
      if (!seen.has(p.blackPlayer.id)) {
        players.push({ ...p.blackPlayer, pairing: p });
        seen.add(p.blackPlayer.id);
      }
    }
    const q = search.trim().toLowerCase();
    if (!q) return players.slice(0, 25);
    return players.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 25);
  }, [pairings, search]);

  const submit = async (
    claimedResult: "WHITE_WIN" | "BLACK_WIN" | "DRAW",
  ) => {
    if (state.step !== "pickResult") return;
    const { pairing, playerId } = state;
    setState({ step: "submitting", pairing, playerId });
    try {
      // Lenient error body (was `.catch(() => null)`): only `error` is read
      // through `?.`, absent from `{}` as from null.
      const res = await apiFetch(
        `/api/public/tournaments/${slugOrId}/kiosk/submit-result`,
        {
          method: "POST",
          body: {
            pairingId: pairing.pairingId,
            claimedResult,
            playerId,
          },
          parse: "none",
          errorBody: "lenient",
        },
      );
      if (!res.ok) {
        toast.error(res.error ?? t("submitFailed"));
        setState({ step: "pickResult", pairing, playerId });
        return;
      }
      toast.success(t("submitPending"));
      setState({ step: "done" });
      setTimeout(onClose, 1500);
    } catch {
      toast.error(t("submitFailed"));
      setState({ step: "pickResult", pairing, playerId });
    }
  };

  const showSearch =
    state.step === "search" || state.step === "loading";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,.75)",
        padding: 24,
      }}
    >
      <div
        className="bg"
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "relative",
          width: "100%",
          maxWidth: 720,
          background: "var(--bg-surface)",
          border: "1px solid var(--bg-rule)",
          padding: 28,
          color: "var(--bg-ink)",
          boxShadow: "0 20px 60px rgba(0,0,0,.5)",
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t("close")}
          className="bg-btn ghost sm"
          style={{ position: "absolute", right: 12, top: 12 }}
        >
          ✕
        </button>
        <h2
          id={titleId}
          style={{ fontSize: "1.75rem", fontWeight: 600, margin: "0 0 16px", letterSpacing: "-.02em" }}
        >
          {t("submitResultTitle")}
        </h2>

        {state.step === "search" && state.loadError && (
          <p
            role="alert"
            style={{ color: "var(--bg-err)", fontSize: "1rem", marginBottom: 8 }}
          >
            {t("loadError")}
          </p>
        )}

        {showSearch && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <p style={{ color: "var(--bg-muted)", fontSize: "1rem", margin: 0 }}>
              {t("submitSearchPrompt")}
            </p>
            <input
              autoFocus
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchPlaceholder")}
              className="bg-input"
              style={{ fontSize: "1.25rem", padding: "12px 14px" }}
            />
            {state.step === "loading" ? (
              <p style={{ color: "var(--bg-muted)" }}>…</p>
            ) : candidates.length === 0 ? (
              <p style={{ color: "var(--bg-muted)" }}>{t("noMatchingPlayers")}</p>
            ) : (
              <ul
                style={{
                  maxHeight: 384,
                  overflowY: "auto",
                  listStyle: "none",
                  margin: 0,
                  padding: 0,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                  border: "1px solid var(--bg-rule)",
                }}
              >
                {candidates.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setState({
                          step: "pickResult",
                          pairing: c.pairing,
                          playerId: c.id,
                        })
                      }
                      style={{
                        width: "100%",
                        padding: "12px 16px",
                        textAlign: "left",
                        fontSize: "1.125rem",
                        background: "transparent",
                        border: 0,
                        cursor: "pointer",
                        color: "var(--bg-ink)",
                        borderBottom: "1px solid var(--bg-rule)",
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-bg2)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                    >
                      <span style={{ fontWeight: 500 }}>{c.name}</span>
                      <span
                        className="mono"
                        style={{
                          marginLeft: 12,
                          fontSize: "0.8125rem",
                          color: "var(--bg-muted)",
                          letterSpacing: ".04em",
                        }}
                      >
                        {t("board")} {c.pairing.boardNumber} · vs{" "}
                        {c.id === c.pairing.whitePlayer.id
                          ? c.pairing.blackPlayer.name
                          : c.pairing.whitePlayer.name}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {state.step === "pickResult" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <p style={{ color: "var(--bg-muted)", fontSize: "1rem", margin: 0 }}>{t("pickResultPrompt")}</p>
            <div
              style={{
                border: "1px solid var(--bg-rule)",
                background: "var(--bg-bg2)",
                padding: 18,
                fontSize: "1.25rem",
              }}
            >
              <div>
                <span className="mono" style={{ color: "var(--bg-muted)", marginRight: 8, fontSize: "0.8125rem" }}>
                  {t("white")}:
                </span>
                {state.pairing.whitePlayer.name}
              </div>
              <div style={{ marginTop: 4 }}>
                <span className="mono" style={{ color: "var(--bg-muted)", marginRight: 8, fontSize: "0.8125rem" }}>
                  {t("black")}:
                </span>
                {state.pairing.blackPlayer.name}
              </div>
              <div style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", marginTop: 10 }}>
                {t("youAre")}{" "}
                {state.playerId === state.pairing.whitePlayer.id
                  ? t("white")
                  : t("black")}
              </div>
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button
                type="button"
                onClick={() => submit("WHITE_WIN")}
                className="bg-btn lg"
                style={{ flex: 1 }}
              >
                {t("whiteWins")} (1 — 0)
              </button>
              <button
                type="button"
                onClick={() => submit("DRAW")}
                className="bg-btn lg ghost"
                style={{ flex: 1 }}
              >
                {t("draw")} (½ — ½)
              </button>
              <button
                type="button"
                onClick={() => submit("BLACK_WIN")}
                className="bg-btn lg"
                style={{ flex: 1 }}
              >
                {t("blackWins")} (0 — 1)
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                setState({ step: "search", loadError: false })
              }
              className="bg-btn link"
              style={{ alignSelf: "flex-start" }}
            >
              {t("back")}
            </button>
          </div>
        )}

        {state.step === "submitting" && (
          <p style={{ fontSize: "1.375rem" }}>{t("submitting")}</p>
        )}

        {state.step === "done" && (
          <p style={{ fontSize: "1.375rem", color: "var(--bg-ok)", fontWeight: 600 }}>
            {t("submitPending")}
          </p>
        )}
      </div>
    </div>
  );
}

function extractPlayablePairings(
  snap: KioskPairingsSnapshot,
): ActivePairing[] {
  if (snap.variant !== "individual" && snap.variant !== "wam") return [];
  const list =
    snap.variant === "wam"
      ? snap.groups.flatMap((g) => g.pairings)
      : snap.pairings;
  const out: ActivePairing[] = [];
  for (const p of list) {
    if (!p.blackPlayer) continue;
    if (p.result !== "NOT_PLAYED") continue;
    if (snap.roundStatus === "COMPLETED") continue;
    out.push({
      pairingId: p.id,
      boardNumber: p.boardNumber,
      whitePlayer: p.whitePlayer,
      blackPlayer: p.blackPlayer,
      round: snap.round,
    });
  }
  return out;
}
