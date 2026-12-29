import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SerializedApiToken } from "@/lib/validations/api-token";

/**
 * Real server renders (react-dom/server) of the account API-tokens UI.
 * `useTranslations()` returns "namespace.key" (src/test/setup-intl.ts), so
 * assertions are about i18n keys — which doubles as a "no hardcoded copy"
 * check. Dialogs render through a portal and are therefore absent from the
 * static markup; their wiring is pinned by source guards below.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { ApiTokensManager } from "../api-tokens-manager";
import { ApiTokensTable } from "../api-tokens-table";
import { McpConfigSnippet } from "../copyable-code";

function token(overrides: Partial<SerializedApiToken> = {}): SerializedApiToken {
  return {
    id: "tok1",
    name: "Claude Desktop",
    prefix: "opk_a1b2c3",
    scope: "READ",
    allowDestructive: false,
    status: "active",
    expiresAt: "2027-01-01T00:00:00.000Z",
    lastUsedAt: null,
    revokedAt: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf-8");

describe("ApiTokensManager render", () => {
  const html = renderToStaticMarkup(<ApiTokensManager initialTokens={[]} maxActive={25} />);

  it("renders the create form with name, scope radios, destructive checkbox and expiry select", () => {
    expect(html).toContain('id="api-token-name"');
    expect(html).toContain("apiTokens.nameLabel");
    expect(html).toContain('value="READ"');
    expect(html).toContain('value="READ_WRITE"');
    expect(html).toContain("apiTokens.scopeLabel");
    expect(html).toContain("apiTokens.destructiveLabel");
    expect(html).toContain('id="api-token-expiry"');
  });

  it("defaults to READ scope with the destructive checkbox disabled", () => {
    const radios = html.match(/<input type="radio"[^>]*>/g) ?? [];
    const readRadio = radios.find((r) => r.includes('value="READ"'));
    const writeRadio = radios.find((r) => r.includes('value="READ_WRITE"'));
    expect(readRadio).toMatch(/\bchecked=""/);
    expect(writeRadio).not.toMatch(/\bchecked=""/);
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled/);
    // Disabled state explains why.
    expect(html).toContain("apiTokens.destructiveRequiresWrite");
  });

  it("offers the 30 / 90 / 365 / never expiry presets, 90 selected", () => {
    const options = html.match(/<option[^>]*value="([^"]+)"/g) ?? [];
    expect(options.map((o) => o.match(/value="([^"]+)"/)![1])).toEqual(["30", "90", "365", "never"]);
    expect(html).toMatch(/<option[^>]*value="90"[^>]*selected/);
  });

  it("shows the empty state when the user has no tokens", () => {
    expect(html).toContain('data-testid="api-tokens-empty"');
    expect(html).toContain("apiTokens.empty");
    expect(html).not.toContain('data-testid="api-tokens-table"');
  });

  it("shows the active-token limit hint and an enabled create button", () => {
    expect(html).toContain("apiTokens.limitHint");
    expect(html).not.toMatch(/data-testid="api-token-create"[^>]*disabled/);
  });

  it("disables create once the active limit is reached", () => {
    const full = renderToStaticMarkup(
      <ApiTokensManager initialTokens={[token({ id: "a" }), token({ id: "b" })]} maxActive={2} />,
    );
    expect(full).toMatch(/<button[^>]*disabled[^>]*data-testid="api-token-create"|<button[^>]*data-testid="api-token-create"[^>]*disabled/);
  });
});

describe("ApiTokensTable render", () => {
  const html = renderToStaticMarkup(
    <ApiTokensTable
      emptyText="EMPTY"
      onRevoke={() => {}}
      tokens={[
        token({ id: "a", name: "Writer", scope: "READ_WRITE", allowDestructive: true, lastUsedAt: "2026-11-01T10:00:00.000Z" }),
        token({ id: "b", name: "Old", status: "expired", expiresAt: "2026-01-01T00:00:00.000Z" }),
        token({ id: "c", name: "Gone", status: "revoked", expiresAt: null, revokedAt: "2026-10-05T00:00:00.000Z" }),
      ]}
    />,
  );

  it("renders one row per token with prefix, scope and status pill", () => {
    expect((html.match(/data-testid="api-token-row"/g) ?? []).length).toBe(3);
    expect(html).toContain("opk_a1b2c3…");
    expect(html).toContain("apiTokens.scopeReadWrite");
    expect(html).toContain("apiTokens.scopeRead");
    expect(html).toContain('class="bg-tag ok"');
    expect(html).toContain('class="bg-tag warn"');
    expect(html).toContain('class="bg-tag muted"');
  });

  it("badges destructive tokens", () => {
    expect(html).toContain("apiTokens.destructiveBadge");
    expect((html.match(/apiTokens\.destructiveBadge/g) ?? []).length).toBe(1);
  });

  it("uses fallbacks for never-used and never-expiring tokens", () => {
    expect(html).toContain("apiTokens.neverUsed");
    expect(html).toContain("apiTokens.neverExpires");
  });

  it("offers revoke for active and expired tokens only", () => {
    expect((html.match(/apiTokens\.revoke:/g) ?? []).length).toBe(2);
    expect(html).not.toContain("apiTokens.revoke: Gone");
  });

  it("keeps the token prefix LTR in RTL locales", () => {
    expect(html).toMatch(/dir="ltr"[^>]*>opk_a1b2c3…|>opk_a1b2c3…/);
    expect(html).toContain('dir="ltr"');
  });

  it("renders the provided empty text when there are no tokens", () => {
    const empty = renderToStaticMarkup(<ApiTokensTable tokens={[]} emptyText="EMPTY" onRevoke={() => {}} />);
    expect(empty).toContain("EMPTY");
    expect(empty).not.toContain("<table");
  });
});

describe("McpConfigSnippet render", () => {
  it("renders the placeholder snippet with a copy button", () => {
    const html = renderToStaticMarkup(<McpConfigSnippet />);
    expect(html).toContain("apiTokens.mcpConfigTitle");
    expect(html).toContain("apiTokens.mcpConfigHelp");
    expect(html).toContain("/api/mcp");
    expect(html).toContain("Bearer &lt;token&gt;");
    expect(html).toContain('aria-label="apiTokens.copyConfig"');
  });

  it("embeds the real token when given one", () => {
    const html = renderToStaticMarkup(<McpConfigSnippet token="opk_secret" />);
    expect(html).toContain("Bearer opk_secret");
    expect(html).toContain("apiTokens.mcpConfigHelpWithToken");
  });
});

describe("api tokens UI source guards", () => {
  const manager = read("src/components/account/api-tokens-manager.tsx");
  const table = read("src/components/account/api-tokens-table.tsx");
  // CopyableCode (button + toasts) is shared from components/ui/.
  const copy = read("src/components/ui/copyable-code.tsx");

  it("validates the create form with the shared Zod schema via React Hook Form", () => {
    expect(manager).toMatch(/zodResolver\(apiTokenCreateSchema\)/);
    expect(manager).toContain('from "@/lib/validations/api-token"');
  });

  it("posts to /api/me/tokens and revokes via DELETE /api/me/tokens/{id}", () => {
    expect(manager).toContain('"/api/me/tokens"');
    expect(manager).toMatch(/\/api\/me\/tokens\/\$\{encodeURIComponent\(token\.id\)\}/);
    expect(manager).toContain('method: "DELETE"');
  });

  it("shows the plaintext once in a dialog with warning, copy and MCP snippet", () => {
    expect(manager).toContain("plaintextDialogWarning");
    expect(manager).toContain("disablePointerDismissal");
    expect(manager).toMatch(/<CopyableCode[^>]*created\.plaintext/);
    expect(manager).toMatch(/<McpConfigSnippet token=\{created\.plaintext\}/);
    // The plaintext is dropped from state as soon as the dialog closes.
    expect(manager).toContain("setCreated(null)");
  });

  it("revokes only after an AlertDialog confirm", () => {
    expect(table).toContain('from "@/components/ui/alert-dialog"');
    expect(table).toContain("revokeConfirmTitle");
    expect(table).toContain("revokeConfirmBody");
  });

  it("uses sonner toasts, never alert()/confirm()", () => {
    for (const src of [manager, table, copy]) {
      expect(src).not.toMatch(/\balert\(/);
      expect(src).not.toMatch(/\bconfirm\(/);
    }
    expect(manager).toContain('from "sonner"');
    expect(copy).toContain('from "sonner"');
  });
});
