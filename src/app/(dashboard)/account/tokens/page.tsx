import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { PageHeader } from "@/components/board-grid/page-header";
import { ApiTokensManager } from "@/components/account/api-tokens-manager";
import { McpConfigSnippet } from "@/components/account/copyable-code";
import { listApiTokensForUser } from "@/lib/api-token/manage";
import { MAX_ACTIVE_TOKENS_PER_USER } from "@/lib/api-token/constants";
import { serializeApiToken } from "@/lib/validations/api-token";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("apiTokens") }) };
}

/**
 * Personal API tokens (docs/plans/mcp-full-surface.md A7). Every signed-in
 * role may hold tokens; what a token can do is bounded by the owner's role
 * and the token's scope.
 */
export default async function AccountTokensPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?next=/account/tokens");

  const rows = await listApiTokensForUser(session.user.id);
  const now = new Date();
  const tokens = rows.map((r) => serializeApiToken(r, now));

  const t = await getTranslations("apiTokens");
  const tProfile = await getTranslations("arbiterProfile.settings");

  return (
    <div className="bg">
      <PageHeader
        title={t("title")}
        subtitle={t("description")}
        actions={
          <Link href="/account/profile" className="bg-btn ghost">
            {tProfile("pageTitle")}
          </Link>
        }
      />
      {/* min-w-0: grid items default to min-width:auto, so the unwrapped MCP
          JSON snippet would widen the 1fr track past the viewport on mobile. */}
      <div className="bg-2col">
        <main className="main min-w-0">
          <ApiTokensManager initialTokens={tokens} maxActive={MAX_ACTIVE_TOKENS_PER_USER} />
        </main>
        <aside className="side min-w-0">
          <McpConfigSnippet />
        </aside>
      </div>
    </div>
  );
}
