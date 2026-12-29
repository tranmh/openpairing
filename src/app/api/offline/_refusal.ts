import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { OFFLINE_OFF_FEATURES, isOffInOfflineProfile, type OfflineOffFeature } from "@/lib/offline/features";

/**
 * The explained refusal of a feature the offline profile switches off
 * (docs/plans/offline-single-binary.md, Phase 1, finding 11): 409
 * `{ error, code: "OFFLINE_UNAVAILABLE", feature }` in the request's
 * language. One builder for both ways a request is refused: the proxy's
 * rewrite to `/api/offline/unavailable` (a route that does nothing but the
 * switched-off thing) and `offlineFeatureRefusal` at the start of a route
 * that only partly needs it (the profile claim's e-mail mode).
 */
export async function offlineRefusalResponse(asked: string | null): Promise<Response> {
  const feature = OFFLINE_OFF_FEATURES.find((f) => f === asked) ?? null;
  const t = await getTranslations("offlineProfile");
  // Mail has its own text: what was asked for would never arrive.
  const error = feature === "mail" ? t("mailUnavailable") : t("featureUnavailable");
  return NextResponse.json({ error, code: "OFFLINE_UNAVAILABLE", feature }, { status: 409 });
}

/** The refusal when `feature` is switched off (offline profile), else null — for `pass(…)`. */
export async function offlineFeatureRefusal(feature: OfflineOffFeature): Promise<Response | null> {
  return isOffInOfflineProfile(feature) ? offlineRefusalResponse(feature) : null;
}
