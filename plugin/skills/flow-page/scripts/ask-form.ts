import type { Receipt } from "./model.ts";

type AskQuestions = NonNullable<Receipt["ask"]>["questions"];

export function askFormHtml(questions: AskQuestions, details?: ReadonlyMap<string, readonly string[]>): string {
  let html = "<form>";
  for (const q of questions) {
    const name = Bun.escapeHTML(q.id);
    const type = q.multi ? "checkbox" : "radio";
    html += `<fieldset><legend>${Bun.escapeHTML(q.question)}</legend>`;
    const context = details?.get(q.id);
    for (const [i, option] of q.options.entries()) {
      const label = Bun.escapeHTML(option.label);
      html += `<label><input type="${type}" name="${name}" value="${label}"${i === q.recommended ? " checked" : ""}>${label}${context ? ` · ${Bun.escapeHTML(context[i]!)}` : ""}</label>`;
    }
    html += "</fieldset>";
  }
  return html + "</form>";
}
