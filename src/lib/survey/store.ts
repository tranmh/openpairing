/**
 * The survey after a tournament in the database
 * (docs/plans/score-sheets-dwz-surveys-readability.md). Who took part and what
 * was answered are two tables without a link and without a time. What the
 * arbiter reads is in `loadResults` only: numbers from five answers on, never
 * who took part.
 */
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db-errors";
import { sign } from "@/lib/email/preferences";
import { completedMailRecipientsWhere } from "@/lib/notify/tournament-completed";
import { answersSchema, cleanAnswers, readQuestions, summarize, type Answers, type Question, type SurveyResults } from "./questions";

/** Who may answer: the players who played or were still in at the end. */
const participantsWhere = (tournamentId: string): Prisma.PlayerWhereInput => {
  const { email: _email, ...where } = completedMailRecipientsWhere(tournamentId);
  return where;
};

const seal = (tournamentId: string, playerId: string) => sign(`survey|${tournamentId}|${playerId}`);
/** The personal key in a participant's mail. */
export const surveyKey = (tournamentId: string, playerId: string): string => `${playerId}.${seal(tournamentId, playerId)}`;
export function playerOfKey(tournamentId: string, key: string | null | undefined): string | null {
  const [playerId, given, ...rest] = (key ?? "").split(".");
  if (!playerId || !given || rest.length > 0) return null;
  const [a, b] = [Buffer.from(given), Buffer.from(seal(tournamentId, playerId))];
  return a.length === b.length && timingSafeEqual(a, b) ? playerId : null;
}

export interface OpenSurvey {
  questions: Question[];
  /** The visitor's players; `done`: has answered. */
  players: { id: string; name: string; done: boolean }[];
}

/** The survey as the visitor sees it; null: none, or the tournament is not over. */
export async function loadOpenSurvey(tournament: { id: string; status: string }, players: ReadonlySet<string>): Promise<OpenSurvey | null> {
  if (tournament.status !== "COMPLETED") return null;
  const survey = await db.survey.findUnique({ where: { tournamentId: tournament.id } });
  if (!survey) return null;
  const rows = players.size === 0 ? [] : await db.player.findMany({ where: { ...participantsWhere(tournament.id), id: { in: [...players] } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const done = new Set((await db.surveyParticipant.findMany({ where: { surveyId: survey.id, playerId: { in: rows.map((r) => r.id) } }, select: { playerId: true } })).map((p) => p.playerId));
  return { questions: readQuestions(survey.questions), players: rows.map((p) => ({ ...p, done: done.has(p.id) })) };
}

export const surveyAnswerSchema = z.object({ playerId: z.string().min(1), key: z.string().max(200).optional(), answers: answersSchema });

export type AnswerOutcome = "ok" | "closed" | "notYours" | "already" | "invalid";

/** One answer per person; both rows in one transaction, neither names the other. */
export async function answerSurvey(tournament: { id: string; status: string }, players: ReadonlySet<string>, playerId: string, answers: Answers): Promise<AnswerOutcome> {
  if (tournament.status !== "COMPLETED") return "closed";
  if (!players.has(playerId) || (await db.player.count({ where: { ...participantsWhere(tournament.id), id: playerId } })) === 0) return "notYours";
  try {
    return await db.$transaction(async (tx): Promise<AnswerOutcome> => {
      const [survey] = await tx.$queryRaw<{ id: string; questions: unknown }[]>`SELECT "id", "questions" FROM "Survey" WHERE "tournamentId" = ${tournament.id} FOR SHARE`;
      if (!survey) return "closed";
      const clean = cleanAnswers(readQuestions(survey.questions), answers);
      if (!clean) return "invalid";
      await tx.surveyParticipant.create({ data: { surveyId: survey.id, playerId } });
      await tx.surveyAnswer.create({ data: { surveyId: survey.id, answers: clean } });
      return "ok";
    });
  } catch (err) {
    if (isUniqueViolation(err)) return "already";
    throw err;
  }
}

export interface ArbiterSurvey extends SurveyResults {
  questions: Question[];
}

export async function loadArbiterSurvey(tournamentId: string): Promise<ArbiterSurvey | null> {
  const survey = await db.survey.findUnique({ where: { tournamentId }, include: { answers: { select: { answers: true } } } });
  if (!survey) return null;
  const questions = readQuestions(survey.questions);
  return { questions, ...summarize(questions, survey.answers.map((a) => answersSchema.safeParse(a.answers).data ?? {})) };
}

/** Writes the questions; false: somebody has answered, they stay as they are. */
export async function saveSurvey(tournamentId: string, questions: Question[]): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const [survey] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Survey" WHERE "tournamentId" = ${tournamentId} FOR UPDATE`;
    if (!survey) {
      await tx.survey.create({ data: { tournamentId, questions } });
      return true;
    }
    if ((await tx.surveyAnswer.count({ where: { surveyId: survey.id } })) > 0) return false;
    await tx.survey.update({ where: { id: survey.id }, data: { questions } });
    return true;
  });
}
