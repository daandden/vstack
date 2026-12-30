import { quizId } from '#flow/quiz.ts';
import type { PickerPresence } from '#flow/host-api.ts';
import type { Flow, ResultView } from './flow';
import { shortReadingTime } from './format';

export function activeQuiz(r: ResultView, pickers: PickerPresence[]) {
  if (!r.quiz) return;
  for (const picker of pickers) {
    if (picker.stage !== r.stage) continue;
    const id = picker.question ?? picker.questions[0];
    const index = r.quiz.questions.findIndex(q => quizId(r, q.ref) === id);
    if (index >= 0) return index;
  }
}

const words = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const count = (n: number) => words[n] ?? String(n);

export function quizFor(r: ResultView, flow: Flow, pickers: PickerPresence[]) {
  if (!r.quiz) return;
  const current = activeQuiz(r, pickers);
  const questions = r.quiz.questions;
  const live = current !== undefined;
  const newest = flow.stage.get(r.stage)?.results.find(other => other.id === r.id) ?? r;
  const askedIn = (attempt: { revision: number; question: string }) => [newest, ...newest.history]
    .find(version => version.revision === attempt.revision)?.quiz?.questions.find(q => q.ref === attempt.question);
  const attempts = flow.learning.attempts.filter(a => a.result === r.id && a.revision <= r.revision);
  const latest = new Map<string, typeof attempts[number]>();
  for (const a of attempts) {
    if ((latest.get(a.question)?.revision ?? 0) <= a.revision) latest.set(a.question, a);
  }
  const used = new Set<string>();
  let answered = 0, right = 0;
  const rows = (live ? [questions[current]!] : questions).map(q => {
    const attempt = !live && latest.get(q.ref);
    const rule = q.answer;
    const choice = 'choice' in rule ? rule.choice : undefined;
    // A later revision can give the same ref to other words, so only an unchanged question and choice still hold the answer.
    const asked = attempt ? askedIn(attempt) : undefined;
    const answer = attempt && (asked?.choices?.find(c => c.ref === attempt.answer)?.label ?? attempt.answer);
    const samePrompt = asked?.prompt === q.prompt;
    const selected = attempt && samePrompt && q.choices?.find(c => c.ref === attempt.answer && c.label === answer);
    const nowRight = attempt && (choice ? !!selected && choice === attempt.answer : attempt.correct);
    const recorded = attempt && !selected && (samePrompt || !q.choices);
    const changed = attempt && attempt.revision !== r.revision;
    const now = changed && !choice && ('number' in rule ? rule.number : 'text' in rule ? rule.text.join(' or ') : undefined);
    if (attempt) {
      answered++;
      if (nowRight) right++;
      if (selected || recorded) used.add(attempt.id);
    }
    const choices = q.choices?.map((c, i) => {
      const picked = selected === c;
      const correct = !!attempt && choice === c.ref;
      let note = attempt ? undefined : c.detail;
      if (picked && attempt && nowRight !== attempt.correct) {
        note = attempt.correct ? 'Your answer, now wrong. It was right until that day.' : 'Your answer, now right. It was wrong before.';
      } else if (picked) note = correct ? `Your answer. ${q.explanation}` : 'Your answer, wrong.';
      if (correct && !picked) note = q.explanation;
      return { ...c, letter: String.fromCharCode(65 + i), picked, correct, note };
    });
    return {
      id: quizId(r, q.ref), prompt: !live && q.prompt, context: !attempt && q.context, choices,
      answer: recorded && `Your answer: ${answer}, ${attempt.correct ? 'right' : 'wrong'}${attempt.revision === r.revision ? '' : ` in revision ${attempt.revision}`}.`,
      now: typeof now === 'number' || typeof now === 'string' ? `Now: ${now}.` : undefined,
      explanation: attempt && !q.choices && q.explanation,
    };
  });
  const earlier = attempts.filter(a => !used.has(a.id)).map(a => {
    const q = askedIn(a);
    const answer = q?.choices?.find(c => c.ref === a.answer)?.label ?? a.answer;
    return { id: a.id, text: `Revision ${a.revision} · ${q?.prompt ?? a.question} Your answer: ${answer}, ${a.correct ? 'right' : 'wrong'}.` };
  });
  const title = live ? questions[current]!.prompt : answered > 1
    ? `${count(right)} of ${count(answered).toLowerCase()} answers ${right === 1 ? 'was' : 'were'} right` : r.title;
  return {
    title, rows, earlier, optional: live ? !!flow.waiting.first : answered < questions.length,
    meta: live ? `question ${current + 1} of ${questions.length}` : r.captured && shortReadingTime(r.captured),
  };
}
