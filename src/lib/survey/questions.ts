/** The questions of a survey and what comes out of it (docs/plans/score-sheets-dwz-surveys-readability.md). Pure. */
import { z } from "zod";

export const QUESTION_KINDS = ["stars", "choice", "text"] as const;
export const MAX_STARS = 5;
/** Below this many answers nothing but their number is shown. */
export const MIN_ANSWERS = 5;

const id = z.string().regex(/^[a-z0-9]{1,20}$/);
const line = (max: number) => z.string().trim().min(1).max(max);
export const questionSchema = z.discriminatedUnion("kind", [
  z.object({ id, kind: z.literal("stars"), text: line(200) }),
  z.object({ id, kind: z.literal("choice"), text: line(200), options: z.array(line(100)).min(2).max(10) }),
  z.object({ id, kind: z.literal("text"), text: line(200) }),
]);
export type Question = z.infer<typeof questionSchema>;

export const questionsSchema = z
  .array(questionSchema)
  .min(1)
  .max(20)
  .refine((all) => new Set(all.map((q) => q.id)).size === all.length)
  .refine((all) => all.every((q) => q.kind !== "choice" || new Set(q.options).size === q.options.length));
export const surveySchema = z.object({ questions: questionsSchema });

export const readQuestions = (value: unknown): Question[] => {
  const questions = questionsSchema.safeParse(value);
  return questions.success ? questions.data : [];
};

/** An answer by question: stars 1 to 5, the number of the choice from 0, a text. All are optional. */
export const answersSchema = z.record(id, z.union([z.number().int().min(0).max(50), z.string().trim().max(1000)]));
export type Answers = z.infer<typeof answersSchema>;

/** Only what answers one of the questions; null: something does not fit. */
export function cleanAnswers(questions: readonly Question[], answers: Answers): Answers | null {
  const clean: Answers = {};
  for (const [key, value] of Object.entries(answers)) {
    const q = questions.find((x) => x.id === key);
    if (!q) return null;
    if (value === "") continue;
    const fits = q.kind === "text" ? typeof value === "string" : typeof value === "number" && (q.kind === "stars" ? value >= 1 && value <= MAX_STARS : value < q.options.length);
    if (!fits) return null;
    clean[key] = value;
  }
  return clean;
}

export type QuestionResult =
  | { id: string; kind: "stars"; text: string; answered: number; average: number | null; counts: number[] }
  | { id: string; kind: "choice"; text: string; answered: number; options: string[]; counts: number[] }
  | { id: string; kind: "text"; text: string; answered: number; texts: string[] };

/** `results` is null below five answers. */
export interface SurveyResults {
  answers: number;
  results: QuestionResult[] | null;
}

/** Each question by itself: the answers of one person are never shown together. Texts in alphabetical order. */
export function summarize(questions: readonly Question[], answers: readonly Answers[]): SurveyResults {
  if (answers.length < MIN_ANSWERS) return { answers: answers.length, results: null };
  return {
    answers: answers.length,
    results: questions.map((q): QuestionResult => {
      const given = answers.flatMap((a) => (a[q.id] === undefined ? [] : [a[q.id]]));
      const base = { id: q.id, text: q.text, answered: given.length };
      if (q.kind === "text") return { ...base, kind: "text", texts: given.map(String).sort((a, b) => a.localeCompare(b)) };
      const numbers = given.map(Number);
      if (q.kind === "choice") return { ...base, kind: "choice", options: q.options, counts: q.options.map((_, i) => numbers.filter((n) => n === i).length) };
      return { ...base, kind: "stars", average: numbers.length ? numbers.reduce((s, n) => s + n, 0) / numbers.length : null, counts: Array.from({ length: MAX_STARS }, (_, i) => numbers.filter((n) => n === i + 1).length) };
    }),
  };
}

/** A CSV cell: no formula, quotes doubled. */
const cell = (value: string | number) => {
  const s = String(value).replace(/\r?\n/g, " ");
  return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** One line per question and value, for a spreadsheet; semicolons and a byte-order mark as the other CSV files. */
export function resultsCsv(results: readonly QuestionResult[], head: { question: string; answer: string; count: string; average: string }): string {
  const rows: (string | number)[][] = [[head.question, head.answer, head.count]];
  for (const r of results) {
    if (r.kind === "text") for (const text of r.texts) rows.push([r.text, text, 1]);
    else r.counts.forEach((n, i) => rows.push([r.text, r.kind === "stars" ? i + 1 : r.options[i], n]));
    if (r.kind === "stars" && r.average !== null) rows.push([r.text, head.average, r.average.toFixed(2)]);
  }
  return `\uFEFF${rows.map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}
