import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { MIN_ANSWERS, resultsCsv } from "@/lib/survey/questions";
import { loadArbiterSurvey } from "@/lib/survey/store";

/** The results as a CSV file: per question, from five answers on. */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/survey/export", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentAccess(id));
  const results = (await loadArbiterSurvey(id))?.results;
  if (!results) return NextResponse.json({ error: (await getTranslations("apiError"))("surveyTooFew", { min: MIN_ANSWERS }) }, { status: 409 });
  const t = await getTranslations("survey");
  return new NextResponse(resultsCsv(results, { question: t("question"), answer: t("answer"), count: t("count"), average: t("average") }), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="survey.csv"', "Cache-Control": "no-store" },
  });
});
