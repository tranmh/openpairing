"use client";

import { useState } from "react";
import { Controller, useForm, useWatch, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  API_TOKEN_EXPIRY_PRESETS,
  apiTokenCreateDefaults,
  apiTokenCreateSchema,
  type ApiTokenCreate,
  type ApiTokenCreateInput,
  type SerializedApiToken,
} from "@/lib/validations/api-token";
import { expiryOptionValue, parseExpiryOptionValue } from "./api-token-display";
import { ApiTokensTable } from "./api-tokens-table";
import { CopyableCode } from "@/components/ui/copyable-code";
import { McpConfigSnippet } from "./copyable-code";

interface ApiTokensManagerProps {
  initialTokens: SerializedApiToken[];
  /** MAX_ACTIVE_TOKENS_PER_USER, passed from the server page. */
  maxActive: number;
}

interface CreatedToken {
  plaintext: string;
  name: string;
}

/** POST /api/me/tokens, read leniently on both arms (the plaintext is shown once). */
interface CreateTokenBody {
  token?: string;
  apiToken?: SerializedApiToken;
  error?: string;
}

/** DELETE /api/me/tokens/{id}, read leniently on both arms. */
interface RevokeTokenBody {
  apiToken?: SerializedApiToken;
  error?: string;
}

/**
 * Personal API tokens (docs/plans/mcp-full-surface.md A7): create form,
 * one-time plaintext dialog with MCP config snippet, token table with
 * revoke-with-confirm. Talks to /api/me/tokens.
 */
export function ApiTokensManager({ initialTokens, maxActive }: ApiTokensManagerProps) {
  const t = useTranslations("apiTokens");
  const [tokens, setTokens] = useState<SerializedApiToken[]>(initialTokens);
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<ApiTokenCreateInput, unknown, ApiTokenCreate>({
    resolver: zodResolver(apiTokenCreateSchema),
    defaultValues: apiTokenCreateDefaults,
  });

  const scope = useWatch({ control, name: "scope" });
  // Leaving READ_WRITE clears the destructive flag (the schema refuses
  // allowDestructive without READ_WRITE).
  const scopeField = register("scope", {
    onChange: (e: { target: { value: string } }) => {
      if (e.target.value !== "READ_WRITE") setValue("allowDestructive", false);
    },
  });
  const canBeDestructive = scope === "READ_WRITE";
  const activeCount = tokens.filter((tok) => tok.status === "active").length;
  const atLimit = activeCount >= maxActive;

  async function onSubmit(data: ApiTokenCreate) {
    try {
      const res = await apiFetch<CreateTokenBody, CreateTokenBody>("/api/me/tokens", {
        method: "POST",
        body: data,
        parse: "lenient",
        errorBody: "lenient",
      });
      const body = res.ok ? res.data : res.body;
      if (!res.ok || !body.token || !body.apiToken) {
        toast.error(body.error ?? t("createFailed"));
        return;
      }
      const apiToken = body.apiToken;
      setTokens((curr) => [apiToken, ...curr]);
      setCreated({ plaintext: body.token, name: apiToken.name });
      reset(apiTokenCreateDefaults);
      toast.success(t("createSuccess"));
    } catch {
      toast.error(t("createFailed"));
    }
  }

  async function revoke(token: SerializedApiToken) {
    setRevokingId(token.id);
    try {
      const res = await apiFetch<RevokeTokenBody, RevokeTokenBody>(`/api/me/tokens/${encodeURIComponent(token.id)}`, {
        method: "DELETE",
        parse: "lenient",
        errorBody: "lenient",
      });
      const body = res.ok ? res.data : res.body;
      if (!res.ok || !body.apiToken) {
        toast.error(body.error ?? t("revokeFailed"));
        return;
      }
      const updated = body.apiToken;
      setTokens((curr) => curr.map((tok) => (tok.id === updated.id ? updated : tok)));
      toast.success(t("revokeSuccess"));
    } catch {
      toast.error(t("revokeFailed"));
    } finally {
      setRevokingId(null);
    }
  }

  const nameError =
    errors.name?.type === "too_big" ? t("nameTooLong") : errors.name ? t("nameRequired") : null;

  return (
    <>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="bg-form-card" data-testid="api-token-form">
        <h2>{t("createTitle")}</h2>

        <div className="bg-field" style={{ marginBottom: 14 }}>
          <label htmlFor="api-token-name" className="bg-label">
            {t("nameLabel")}
          </label>
          <input
            id="api-token-name"
            className="bg-input"
            maxLength={80}
            autoComplete="off"
            placeholder={t("namePlaceholder")}
            aria-invalid={nameError ? true : undefined}
            aria-describedby="api-token-name-help"
            {...register("name")}
          />
          <small id="api-token-name-help">{t("nameHelp")}</small>
          {nameError ? (
            <small role="alert" style={{ color: "var(--bg-err)" }}>
              {nameError}
            </small>
          ) : null}
        </div>

        <fieldset className="bg-field" style={{ border: 0, padding: 0, margin: "0 0 14px" }}>
          <legend className="bg-label">{t("scopeLabel")}</legend>
          <ScopeOption
            value="READ"
            label={t("scopeRead")}
            help={t("scopeReadHelp")}
            inputProps={scopeField}
          />
          <ScopeOption
            value="READ_WRITE"
            label={t("scopeReadWrite")}
            help={t("scopeReadWriteHelp")}
            inputProps={scopeField}
          />
        </fieldset>

        <div className="bg-field" style={{ marginBottom: 14 }}>
          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 8,
              fontSize: "0.8125rem",
              cursor: canBeDestructive ? "pointer" : "not-allowed",
              opacity: canBeDestructive ? 1 : 0.7,
            }}
          >
            <input
              type="checkbox"
              disabled={!canBeDestructive}
              aria-describedby="api-token-destructive-help"
              style={{ marginTop: 3 }}
              data-testid="api-token-destructive"
              {...register("allowDestructive")}
            />
            <span style={{ fontWeight: 500 }}>{t("destructiveLabel")}</span>
          </label>
          <small id="api-token-destructive-help">
            {canBeDestructive ? t("destructiveHelp") : t("destructiveRequiresWrite")}
          </small>
        </div>

        <div className="bg-field" style={{ marginBottom: 14, maxWidth: 260 }}>
          <label htmlFor="api-token-expiry" className="bg-label">
            {t("expiryLabel")}
          </label>
          <Controller
            control={control}
            name="expiresInDays"
            render={({ field }) => (
              <select
                id="api-token-expiry"
                className="bg-select"
                aria-describedby="api-token-expiry-help"
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                value={expiryOptionValue(field.value ?? null)}
                onChange={(e) => field.onChange(parseExpiryOptionValue(e.target.value))}
              >
                {API_TOKEN_EXPIRY_PRESETS.map((days) => (
                  <option key={expiryOptionValue(days)} value={expiryOptionValue(days)}>
                    {days === null ? t("expiryNever") : t("expiryDays", { days })}
                  </option>
                ))}
              </select>
            )}
          />
          <small id="api-token-expiry-help">{t("expiryHelp")}</small>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <button
            type="submit"
            className="bg-btn acc"
            disabled={isSubmitting || atLimit}
            data-testid="api-token-create"
          >
            {isSubmitting ? t("creating") : t("createButton")}
          </button>
          <small style={{ color: atLimit ? "var(--bg-err)" : "var(--bg-muted)", fontSize: "0.75rem" }}>
            {t("limitHint", { max: maxActive })}
          </small>
        </div>
      </form>

      <section className="bg-form-card" aria-labelledby="api-tokens-table-title">
        <h2 id="api-tokens-table-title">{t("tableTitle")}</h2>
        <ApiTokensTable
          tokens={tokens}
          emptyText={t("empty")}
          onRevoke={revoke}
          revokingId={revokingId}
        />
      </section>

      <Dialog
        open={created !== null}
        disablePointerDismissal
        onOpenChange={(open) => {
          if (!open) setCreated(null);
        }}
      >
        {/* grid-cols-1 = minmax(0,1fr): the token/JSON blocks scroll inside
            their <pre> instead of widening the dialog past the viewport. */}
        <DialogContent className="grid-cols-1 sm:max-w-xl" data-testid="api-token-plaintext-dialog">
          <DialogHeader>
            <DialogTitle>{t("plaintextDialogTitle")}</DialogTitle>
            <DialogDescription>{created?.name}</DialogDescription>
          </DialogHeader>
          <p
            role="alert"
            style={{
              margin: 0,
              padding: "8px 12px",
              borderInlineStart: "3px solid var(--bg-warn)",
              background: "var(--bg-bg2)",
              color: "var(--bg-ink)",
              fontSize: "0.8125rem",
            }}
          >
            {t("plaintextDialogWarning")}
          </p>
          {created ? (
            <>
              <CopyableCode value={created.plaintext} copyLabel={t("copyToken")} testId="api-token-plaintext" />
              <McpConfigSnippet token={created.plaintext} />
            </>
          ) : null}
          <DialogFooter>
            <button
              type="button"
              className="bg-btn acc"
              data-testid="api-token-plaintext-done"
              onClick={() => setCreated(null)}
            >
              {t("done")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ScopeOption({
  value,
  label,
  help,
  inputProps,
}: {
  value: "READ" | "READ_WRITE";
  label: string;
  help: string;
  inputProps: UseFormRegisterReturn<"scope">;
}) {
  const id = `api-token-scope-${value}`;
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 6 }}>
      <input
        type="radio"
        id={id}
        value={value}
        // RHF checks the default via ref after hydration; mirror it in SSR
        // markup so the form never paints with no scope selected.
        defaultChecked={value === apiTokenCreateDefaults.scope}
        aria-describedby={`${id}-help`}
        style={{ marginTop: 3 }}
        {...inputProps}
      />
      <div>
        <label htmlFor={id} style={{ fontSize: "0.8125rem", fontWeight: 500, cursor: "pointer" }}>
          {label}
        </label>
        <div id={`${id}-help`} style={{ color: "var(--bg-muted)", fontSize: "0.75rem" }}>
          {help}
        </div>
      </div>
    </div>
  );
}
