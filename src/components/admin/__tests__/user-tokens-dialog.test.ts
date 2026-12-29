import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Source guards for the admin "API tokens" action. The dialog renders
 * through a Base UI portal (absent from react-dom/server output), so its
 * wiring is pinned at source level; the shared table it embeds is render-
 * tested in src/components/account/__tests__/api-tokens-manager.test.tsx and
 * the permission rule in src/lib/admin/__tests__/user-management-ui.test.ts.
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf-8");
const dialog = read("src/components/admin/user-tokens-dialog.tsx");
const table = read("src/components/admin/user-table.tsx");

describe("UserTokensDialog", () => {
  it("is a client component built on the shadcn Dialog", () => {
    expect(dialog).toMatch(/^["']use client["']/m);
    expect(dialog).toContain('from "@/components/ui/dialog"');
  });

  it("lists via GET and revokes via DELETE on the admin token routes", () => {
    expect(dialog).toMatch(/`\/api\/admin\/users\/\$\{encodeURIComponent\(user\.id\)\}\/tokens`/);
    expect(dialog).toMatch(/\/tokens\/\$\{encodeURIComponent\(token\.id\)\}/);
    expect(dialog).toContain('method: "DELETE"');
  });

  it("reuses the shared table (revoke-with-confirm) and admin copy", () => {
    expect(dialog).toContain('from "@/components/account/api-tokens-table"');
    expect(dialog).toContain('t("tokensDialogTitle"');
    expect(dialog).toContain('t("tokensEmpty")');
    expect(dialog).toContain('t("tokenRevoked")');
  });

  it("surfaces load/revoke failures with toast or inline alert, never alert()", () => {
    expect(dialog).toContain('from "sonner"');
    expect(dialog).toContain("loadFailed");
    expect(dialog).toContain("revokeFailed");
    expect(dialog).not.toMatch(/\balert\(/);
  });
});

describe("UserTable tokens action", () => {
  it("gates the button with canManageTokens and opens UserTokensDialog", () => {
    expect(table).toContain("canManageTokens(currentUserRole, target)");
    expect(table).toContain('t("tokensAction")');
    expect(table).toMatch(/<UserTokensDialog user=\{tokensFor\}/);
  });
});
