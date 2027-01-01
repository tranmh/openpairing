import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { exit, parseBody, route } from "@/lib/api/route";
import { playerIdsOfIdentity } from "@/lib/online/visitor";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { answerSurvey, playerOfKey, surveyAnswerSchema } from "@/lib/survey/store";
import { visitorIdentity } from "../online/_actions/shared";

/** A participant's one answer: by the personal key of the mail, or as the visitor's own player. */
export const POST = route<{ slugOrId: string }>("POST /api/public/tournaments/[slugOrId]/survey", { ns: "apiError" }, async (request, { slugOrId }) => {
  const t = await getTranslations("apiError");
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  if (!tournament) exit(NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 }));
  const { playerId, key, answers } = await parseBody(request, surveyAnswerSchema, { ns: "apiError", key: "invalidData" });
  const players = await playerIdsOfIdentity(tournament.id, await visitorIdentity(tournament.id));
  const byKey = playerOfKey(tournament.id, key);
  if (byKey) players.add(byKey);
  const outcome = await answerSurvey(tournament, players, playerId, answers);
  if (outcome === "ok") return NextResponse.json({ success: true });
  const [error, status] = ({ closed: ["surveyClosed", 409], already: ["surveyAlready", 409], notYours: ["surveyNotYours", 403], invalid: ["invalidData", 400] } as const)[outcome];
  return NextResponse.json({ error: t(error) }, { status });
});
