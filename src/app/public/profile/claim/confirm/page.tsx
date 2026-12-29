import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { verifyProfileClaimToken } from "@/lib/magic-link";
import { confirmProfileClaim } from "@/lib/profile/confirm-claim";
import { buildPageTitle } from "@/lib/metadata/page-title";
// Phase C: PLAYER Users authenticate via /api/auth/email-link only.

export async function generateMetadata(): Promise<Metadata> {
  const tPage = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: tPage("claimProfileConfirm") }) };
}

interface PageProps {
  searchParams: Promise<{ t?: string }>;
}

export default async function ProfileClaimConfirmPage({ searchParams }: PageProps) {
  const { t: token } = await searchParams;
  const t = await getTranslations("profileClaim");
  if (!token) {
    return (
      <div className="mx-auto max-w-md py-12 text-center">
        <p>{t("missingToken")}</p>
      </div>
    );
  }
  const verified = await verifyProfileClaimToken(token);
  if (!verified) {
    return (
      <div className="mx-auto max-w-md py-12 text-center">
        <p>{t("invalidOrExpiredToken")}</p>
      </div>
    );
  }
  const result = await confirmProfileClaim(verified);
  if (result.status === "conflict") {
    // Same invariant as the by-code claim path: a profile already claimed
    // by a different user is never rebound via a magic link.
    return (
      <div className="mx-auto max-w-md py-12 text-center">
        <p>{t("alreadyClaimed")}</p>
      </div>
    );
  }

  redirect(`/public/players/${encodeURIComponent(result.profileKey)}`);
}
