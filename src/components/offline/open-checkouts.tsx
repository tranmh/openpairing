import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { listOpenCheckouts } from "@/lib/offline/checkout";
import { CheckoutReleaseButton } from "./checkout-release-button";

/**
 * Admin → System: every tournament checked out to the offline app
 * (docs/plans/offline-single-binary.md, finding 56 (5)) — tournament, holder,
 * device, since, last upload, and "Release" (break-glass, the admin has owner
 * permission) for a lost laptop. Rendered while the sync setting is on or a
 * checkout is open (one that outlived the setting keeps working, finding 56 (4)).
 */
export async function OpenCheckouts({ syncEnabled }: { syncEnabled: boolean }) {
  const rows = await listOpenCheckouts(db);
  if (!syncEnabled && rows.length === 0) return null;
  const t = await getTranslations("offlineSync");
  const format = await getFormatter();
  const when = (d: Date) => format.dateTime(d, { dateStyle: "medium", timeStyle: "short" });
  return (
    <section data-testid="open-checkouts" aria-labelledby="open-checkouts-title">
      <h2 id="open-checkouts-title" className="text-lg font-semibold mb-1">
        {t("openCheckouts.title")}
      </h2>
      <p className="text-sm text-stone-600 dark:text-stone-400 mb-3">{t("openCheckouts.hint")}</p>
      {rows.length === 0 ? (
        <p className="text-sm" data-testid="open-checkouts-empty">
          {t("openCheckouts.empty")}
        </p>
      ) : (
        // `relative`: the column header's sr-only label is absolutely positioned;
        // without a positioned scroll box it escapes it and widens a phone page.
        <div className="relative overflow-x-auto rounded border">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                <th scope="col" className="p-2">{t("openCheckouts.tournament")}</th>
                <th scope="col" className="p-2">{t("openCheckouts.holder")}</th>
                <th scope="col" className="p-2">{t("openCheckouts.device")}</th>
                <th scope="col" className="p-2">{t("openCheckouts.since")}</th>
                <th scope="col" className="p-2">{t("openCheckouts.lastPush")}</th>
                <th scope="col" className="p-2">
                  <span className="sr-only">{t("release.button")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.tournamentId} className="border-t" data-testid="open-checkout-row">
                  <td className="p-2">
                    <Link href={`/tournaments/${r.tournamentId}`} className="underline">
                      {r.name}
                    </Link>
                  </td>
                  <td className="p-2">{r.holder?.name ?? t("banner.unknownHolder")}</td>
                  <td className="p-2">{r.device ?? "?"}</td>
                  <td className="p-2 whitespace-nowrap">{when(r.since)}</td>
                  <td className="p-2 whitespace-nowrap">{r.lastPushAt ? when(r.lastPushAt) : t("openCheckouts.never")}</td>
                  <td className="p-2">
                    <CheckoutReleaseButton tournamentId={r.tournamentId} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
