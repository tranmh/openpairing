import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { resolveVisitorPlayerIds } from "@/lib/online/visitor";
import { loadOpenSurvey } from "@/lib/survey/store";

/** "How was it?" for a participant who has not answered yet. */
export async function SurveyCard({ tournament }: { tournament: { id: string; publicSlug: string | null; status: string } }) {
  if (tournament.status !== "COMPLETED") return null;
  const survey = await loadOpenSurvey(tournament, await resolveVisitorPlayerIds(tournament.id, (await auth())?.user?.id ?? null));
  if (!survey?.players.some((p) => !p.done)) return null;
  const t = await getTranslations("survey");
  return (
    <section className="bg-form-card" style={{ marginBottom: 20 }} data-testid="survey-card">
      <h2 style={{ marginBottom: 6 }}>{t("cardTitle")}</h2>
      <p style={{ margin: "0 0 12px" }}>{t("cardText")}</p>
      <Link href={`/public/tournaments/${tournament.publicSlug ?? tournament.id}/survey`} className="bg-btn sm">{t("toSurvey")}</Link>
    </section>
  );
}
