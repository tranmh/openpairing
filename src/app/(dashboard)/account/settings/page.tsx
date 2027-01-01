import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { PageHeader } from "@/components/board-grid/page-header";
import { LanguageSwitcher } from "@/components/language-switcher";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("tournament");
  return { title: buildPageTitle({ page: t("settings") }) };
}

/** The account's settings: the way to each of its pages. */
export default async function AccountSettingsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?next=/account/settings");
  const t = await getTranslations("tournament");
  const tAuth = await getTranslations("auth");
  const tMe = await getTranslations("me");
  const tTokens = await getTranslations("apiTokens");
  const ta = await getTranslations("a11y");
  const links = [
    { href: "/account/profile", label: tMe("manageProfiles") },
    { href: "/account/change-password", label: tAuth("changePasswordTitle") },
    { href: "/account/tokens", label: tTokens("title") },
  ];
  return (
    <div className="bg">
      <PageHeader title={t("settings")} subtitle={session.user.email ?? ""} />
      <div style={{ padding: "24px 32px", maxWidth: 720 }} className="space-y-4">
        <ul className="bg-form-card space-y-3">
          {links.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="bg-btn link">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
        <section className="bg-form-card" aria-labelledby="settings-language">
          <h2 id="settings-language" className="bg-label">
            {ta("language")}
          </h2>
          <LanguageSwitcher tone="panel" />
        </section>
      </div>
    </div>
  );
}
