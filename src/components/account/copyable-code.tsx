"use client";

import { useId, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { CopyableCode } from "@/components/ui/copyable-code";
import { MCP_TOKEN_PLACEHOLDER, buildMcpConfigSnippet } from "./api-token-display";

const noopSubscribe = () => () => {};

/** `window.location.origin` on the client, "" during SSR (no hydration mismatch). */
export function useOrigin(): string {
  return useSyncExternalStore(
    noopSubscribe,
    () => window.location.origin,
    () => "",
  );
}

/** MCP client config snippet for this instance. `token` defaults to a placeholder. */
export function McpConfigSnippet({ token }: { token?: string }) {
  const t = useTranslations("apiTokens");
  const origin = useOrigin();
  const titleId = useId();
  const snippet = buildMcpConfigSnippet(origin, token ?? MCP_TOKEN_PLACEHOLDER);
  return (
    <section aria-labelledby={titleId} data-testid="mcp-config" style={{ minWidth: 0 }}>
      <h2 id={titleId} style={{ margin: "0 0 6px" }}>
        {t("mcpConfigTitle")}
      </h2>
      <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem", margin: "0 0 8px" }}>
        {token ? t("mcpConfigHelpWithToken") : t("mcpConfigHelp")}
      </p>
      <CopyableCode value={snippet} copyLabel={t("copyConfig")} testId="mcp-config-snippet" multiline />
    </section>
  );
}
