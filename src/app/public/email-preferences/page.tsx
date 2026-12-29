import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { verifyUnsubscribeToken, setOptedOut, getAllPreferences } from "@/lib/email/preferences";
import type { EmailPreferenceKind } from "@/generated/prisma/client";
import { EmailPreferencesForm } from "./email-preferences-form";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("emailPreferences") }) };
}

interface PageProps {
  searchParams: Promise<{ token?: string }>;
}

export default async function EmailPreferencesPage({ searchParams }: PageProps) {
  const { token } = await searchParams;
  const t = await getTranslations("email.preferences");

  if (!token) {
    return (
      <div className="mx-auto max-w-md py-12 text-center">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="mt-2 text-muted-foreground">{t("invalidLink")}</p>
      </div>
    );
  }

  const payload = verifyUnsubscribeToken(token);
  if (!payload) {
    return (
      <div className="mx-auto max-w-md py-12 text-center">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="mt-2 text-muted-foreground">{t("invalidLink")}</p>
      </div>
    );
  }

  // Auto-opt-out the kind in the unsubscribe token, so a single click works.
  await setOptedOut(payload.email, payload.kind, true);

  const prefs = await getAllPreferences(payload.email);
  const all: Record<EmailPreferenceKind, boolean> = {
    REMINDER: false,
    PAIRING_PUBLISHED: false,
    TOURNAMENT_COMPLETED: false,
    PROFILE_CLAIM: false,
    ALL: false,
  };
  for (const p of prefs) {
    all[p.kind] = p.optedOut;
  }

  return (
    <div className="mx-auto max-w-md space-y-6 py-12">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-muted-foreground">{t("body", { email: payload.email })}</p>
      <EmailPreferencesForm token={token} initial={all} />
    </div>
  );
}
