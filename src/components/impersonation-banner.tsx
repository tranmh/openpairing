import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { EndImpersonationButton } from "./end-impersonation-button";

/**
 * Persistent banner shown while an admin is impersonating another user.
 * Server-rendered so it can never be hidden by a misbehaving client. The
 * banner sits in normal flow at the top of the document — the dashboard
 * navbar already uses `position: sticky`, so making this sticky too would
 * make the two collide. The page reload after start/end impersonation
 * brings the banner back into view; the navbar handles scroll affordance.
 */
export async function ImpersonationBanner() {
  const session = await auth();
  const impersonatedBy = session?.user?.impersonatedBy;
  if (!impersonatedBy) return null;

  const t = await getTranslations("impersonation");
  const userName = session?.user?.name ?? "";

  return (
    <div
      role="alert"
      aria-live="polite"
      className="flex items-center justify-between gap-3 bg-amber-500 px-4 py-2 text-sm text-amber-950 shadow-md print:hidden"
    >
      <div>
        <strong>{t("active")}:</strong>{" "}
        {t("youAreSignedInAs")} <strong>{userName}</strong>{" "}
        <span className="text-amber-900/80">
          ({t("originalAdmin")} <strong>{impersonatedBy.name}</strong>)
        </span>
      </div>
      <EndImpersonationButton />
    </div>
  );
}
