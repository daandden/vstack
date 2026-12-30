import { refuse } from "./fields.ts";
import type { Quiz, Result, State } from "./model.ts";
import type { Attempt } from "./learning.ts";

export const quizId = (r: Pick<Result, "id" | "revision">, ref: string) => `quiz-${r.id}-r${r.revision ?? 1}-${ref}`;

export function quizField(results: Result[], id: string) {
  const match = /^quiz-(result-\d+)-r([1-9]\d*)-(.+)$/.exec(id);
  if (!match) return;
  const result = results.find(r => r.id === match[1] && String(r.revision ?? 1) === match[2]);
  const question = result?.quiz?.questions.find(q => q.ref === match[3]);
  if (result && question) return { result, question };
}

export function quizForm(result: Result) {
  const questions = result.quiz!.questions.map(q => {
    const id = quizId(result, q.ref);
    const legend = `Optional quiz. You can skip this question. ${q.prompt}`;
    const input = q.choices ? q.choices.map(c =>
      `<label><input type="radio" name="${id}" value="${c.ref}">${Bun.escapeHTML(c.label)}</label>`
    ).join("") : `<label>Answer<input type="text" name="${id}"></label>`;
    return { id, html: `<fieldset><legend>${Bun.escapeHTML(legend)}</legend>${input}</fieldset>` };
  });
  return { result: result.id, revision: result.revision, questions: questions.map(q => q.id), html: `<form>${questions.map(q => q.html).join("")}</form>` };
}

export function gradeAttempt(s: State, stage: string, id: string, answer: string, time: string, where: string): Attempt {
  const field = quizField(s.results, id) ?? quizField(s.history, id) ?? refuse(where, "not a published quiz question");
  const { result, question } = field;
  if (result.changed > s.revision) refuse(where, "publish the quiz before recording an attempt");
  if (result.stage !== stage) refuse(where, "record the attempt in the quiz's own Stage");
  if (answer.length > 4096) refuse(where, "answer is too long");
  return { id: crypto.randomUUID(), result: result.id, revision: result.revision ?? 1, question: question.ref, answer, time, correct: correct(question, answer) };
}

function correct(q: Quiz["questions"][number], answer: string): boolean {
  const rule = q.answer;
  if ("choice" in rule) {
    if (!q.choices!.some((c) => c.ref === answer)) refuse("learning", "answer names no choice");
    return answer === rule.choice;
  }
  if ("number" in rule) {
    if (!answer.trim() || !Number.isFinite(Number(answer))) refuse("learning", "answer must be a finite number");
    return Math.abs(Number(answer) - rule.number) <= rule.tolerance;
  }
  const normalize = (v: string) => rule.case_sensitive ? v.trim() : v.trim().toLowerCase();
  return rule.text.some((v) => normalize(v) === normalize(answer));
}
