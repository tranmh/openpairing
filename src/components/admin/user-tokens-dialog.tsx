"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiTokensTable } from "@/components/account/api-tokens-table";
import type { SerializedApiToken } from "@/lib/validations/api-token";

/** GET /api/admin/users/{id}/tokens, read leniently on both arms. */
interface TokenListBody {
  tokens?: SerializedApiToken[];
  error?: string;
}

/** DELETE /api/admin/users/{id}/tokens/{tokenId}, read leniently on both arms. */
interface RevokeTokenBody {
  apiToken?: SerializedApiToken;
  error?: string;
}

type LoadState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; tokens: SerializedApiToken[] };

/**
 * Admin view of one user's API tokens (list + revoke). Backed by
 * /api/admin/users/{id}/tokens; the user table only opens it when
 * `canManageTokens` allows (the API enforces the same tier rule).
 */
export function UserTokensDialog({
  user,
  onClose,
}: {
  user: { id: string; name: string };
  onClose: () => void;
}) {
  const t = useTranslations("admin");
  const tTokens = useTranslations("apiTokens");
  const tc = useTranslations("common");
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<TokenListBody, TokenListBody>(`/api/admin/users/${encodeURIComponent(user.id)}/tokens`, {
      parse: "lenient",
      errorBody: "lenient",
    })
      .then((res) => {
        const body = res.ok ? res.data : res.body;
        if (cancelled) return;
        if (!res.ok || !body.tokens) {
          setState({ kind: "error", message: body.error ?? tTokens("loadFailed") });
          return;
        }
        setState({ kind: "ready", tokens: body.tokens });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "error", message: tTokens("loadFailed") });
      });
    return () => {
      cancelled = true;
    };
  }, [user.id, tTokens]);

  async function revoke(token: SerializedApiToken) {
    setRevokingId(token.id);
    try {
      const res = await apiFetch<RevokeTokenBody, RevokeTokenBody>(
        `/api/admin/users/${encodeURIComponent(user.id)}/tokens/${encodeURIComponent(token.id)}`,
        { method: "DELETE", parse: "lenient", errorBody: "lenient" },
      );
      const body = res.ok ? res.data : res.body;
      if (!res.ok || !body.apiToken) {
        toast.error(body.error ?? tTokens("revokeFailed"));
        return;
      }
      const updated = body.apiToken;
      setState((curr) =>
        curr.kind === "ready"
          ? { kind: "ready", tokens: curr.tokens.map((tok) => (tok.id === updated.id ? updated : tok)) }
          : curr,
      );
      toast.success(t("tokenRevoked"));
    } catch {
      toast.error(tTokens("revokeFailed"));
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {/* Keep the 1rem viewport margin between sm and 4xl (sm:max-w-4xl alone
          would drop it), and grid-cols-1 (= minmax(0,1fr)) so the token table
          scrolls inside its overflow-x wrapper instead of widening the grid. */}
      <DialogContent
        className="grid-cols-1 sm:max-w-[min(56rem,calc(100%-2rem))]"
        data-testid="admin-user-tokens-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t("tokensDialogTitle", { name: user.name })}</DialogTitle>
        </DialogHeader>
        <div aria-live="polite" aria-busy={state.kind === "loading"} className="min-w-0">
          {state.kind === "loading" ? (
            <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem", margin: 0 }}>{tc("loading")}</p>
          ) : state.kind === "error" ? (
            <p role="alert" style={{ color: "var(--bg-err)", fontSize: "0.8125rem", margin: 0 }}>
              {state.message}
            </p>
          ) : (
            <ApiTokensTable
              tokens={state.tokens}
              emptyText={t("tokensEmpty")}
              onRevoke={revoke}
              revokingId={revokingId}
            />
          )}
        </div>
        <DialogFooter>
          <button type="button" className="bg-btn acc" onClick={onClose}>
            {t("close")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
