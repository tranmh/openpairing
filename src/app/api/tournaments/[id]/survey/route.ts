import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { surveySchema } from "@/lib/survey/questions";
import { loadArbiterSurvey, saveSurvey } from "@/lib/survey/store";

type Params = { id: string };

/** The questions, the number of answers and, from five answers on, the results. Never who took part. */
export const GET = route<Params>("GET /api/tournaments/[id]/survey", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentAccess(id));
  return NextResponse.json({ survey: await loadArbiterSurvey(id) });
});

/** Writes the questions; refused once somebody has answered. */
export const PUT = route<Params>("PUT /api/tournaments/[id]/survey", { ns: "common" }, async (request, { id }) => {
  authed(await requireTournamentAccess(id));
  const { questions } = await parseBody(request, surveySchema, { ns: "apiError", key: "invalidData" });
  if (!(await saveSurvey(id, questions))) return NextResponse.json({ error: (await getTranslations("apiError"))("surveyFixed") }, { status: 409 });
  return NextResponse.json({ survey: await loadArbiterSurvey(id) });
});
