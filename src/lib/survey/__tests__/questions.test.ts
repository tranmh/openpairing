import { cleanAnswers, questionsSchema, resultsCsv, summarize, type Answers, type Question } from "../questions";

const questions: Question[] = [
  { id: "a", kind: "stars", text: "Overall" },
  { id: "b", kind: "choice", text: "Again?", options: ["Yes", "No"] },
  { id: "c", kind: "text", text: "Anything else?" },
];
const five: Answers[] = [{ a: 5, b: 0, c: "Zebra" }, { a: 4, b: 0 }, { a: 3, b: 1, c: "=1+1" }, { b: 0 }, {}];

describe("survey", () => {
  it("shows nothing but the number below five answers", () => expect(summarize(questions, five.slice(0, 4))).toEqual({ answers: 4, results: null }));
  it("averages, distribution and texts, each question by itself", () => {
    expect(summarize(questions, five).results).toEqual([
      { id: "a", kind: "stars", text: "Overall", answered: 3, average: 4, counts: [0, 0, 1, 1, 1] },
      { id: "b", kind: "choice", text: "Again?", answered: 4, options: ["Yes", "No"], counts: [3, 1] },
      { id: "c", kind: "text", text: "Anything else?", answered: 2, texts: ["=1+1", "Zebra"] },
    ]);
  });
  it("every question is optional, a value that does not fit is refused", () => {
    expect(cleanAnswers(questions, {})).toEqual({});
    expect(cleanAnswers(questions, { a: 5, c: "" })).toEqual({ a: 5 });
    for (const bad of [{ a: 0 }, { a: 6 }, { b: 2 }, { b: "Yes" }, { c: 1 }, { z: 1 }]) expect(cleanAnswers(questions, bad as never)).toBeNull();
  });
  it("two questions never share an id, two choices never a text", () => {
    expect(questionsSchema.safeParse([questions[0], questions[0]]).success).toBe(false);
    expect(questionsSchema.safeParse([{ id: "b", kind: "choice", text: "x", options: ["A", "A"] }]).success).toBe(false);
  });
  it("CSV without formulas", () => {
    const csv = resultsCsv(summarize(questions, five).results!, { question: "Q", answer: "A", count: "N", average: "Avg" });
    expect(csv).toContain(`"Anything else?";"'=1+1";"1"`);
    expect(csv).toContain(`"Overall";"Avg";"4.00"`);
  });
});
