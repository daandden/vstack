export type Hunk = { old: { start: number; count: number }; new: { start: number; count: number } };
/** One line of a diff as submitted, with the old and new line numbers it stands at. */
export type DiffLine = { kind: "meta" | "hunk" | "ctx" | "del" | "add" | "note"; text: string; old?: number; new?: number; hunk?: number };

const HEADER = /^(diff |index |--- |\+\+\+ |new file mode|deleted file mode|old mode|new mode|similarity index|dissimilarity index|rename from|rename to|copy from|copy to)/;
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** The lines of `s`, without the empty piece after a final line break. */
export const linesOf = (s: string) => {
  const ls = s.split("\n");
  if (ls.at(-1) === "") ls.pop();
  return ls;
};

/** Parses one file's unified diff, or returns why it is not one. Hunk counts must match the lines that follow. */
export function parseDiff(diff: string): { lines: DiffLine[]; hunks: Hunk[] } | string {
  const lines: DiffLine[] = [];
  const hunks: Hunk[] = [];
  let old = 0;
  let neu = 0;
  let leftOld = 0;
  let leftNew = 0;
  const ended = () => {
    const h = hunks.length;
    if (h && (leftOld > 0 || leftNew > 0)) {
      const last = hunks[h - 1]!;
      return `hunk ${h} ends early: its header counts ${last.old.count} old and ${last.new.count} new lines, but ${leftOld} old and ${leftNew} new lines are missing`;
    }
    return undefined;
  };
  for (const [i, text] of linesOf(diff).entries()) {
    const at = `line ${i + 1}`;
    if (leftOld > 0 || leftNew > 0) {
      const mark = text[0] ?? " ";
      if (mark === "\\") {
        lines.push({ kind: "note", text });
        continue;
      }
      if (mark === " ") {
        if (leftOld < 1 || leftNew < 1) return `hunk ${hunks.length} has more lines than its header counts, at ${at}`;
        lines.push({ kind: "ctx", text, old: old++, new: neu++, hunk: hunks.length });
        leftOld--;
        leftNew--;
      } else if (mark === "-") {
        if (leftOld < 1) return `hunk ${hunks.length} has more removed lines than its header counts, at ${at}`;
        lines.push({ kind: "del", text, old: old++, hunk: hunks.length });
        leftOld--;
      } else if (mark === "+") {
        if (leftNew < 1) return `hunk ${hunks.length} has more added lines than its header counts, at ${at}`;
        lines.push({ kind: "add", text, new: neu++, hunk: hunks.length });
        leftNew--;
      } else return `${at} of hunk ${hunks.length} starts with ${JSON.stringify(mark)}; a hunk line starts with a space, -, +, or \\`;
      continue;
    }
    const m = text.match(HUNK);
    if (m) {
      const h: Hunk = { old: { start: Number(m[1]), count: m[2] === undefined ? 1 : Number(m[2]) }, new: { start: Number(m[3]), count: m[4] === undefined ? 1 : Number(m[4]) } };
      hunks.push(h);
      [old, neu, leftOld, leftNew] = [h.old.start, h.new.start, h.old.count, h.new.count];
      lines.push({ kind: "hunk", text, hunk: hunks.length });
      continue;
    }
    if (text.startsWith("\\")) {
      lines.push({ kind: "note", text });
      continue;
    }
    if (HEADER.test(text)) {
      if (hunks.length) return `${at} starts another file's diff; an entry holds one file's diff, so give each file its own entry`;
      lines.push({ kind: "meta", text });
      continue;
    }
    if (hunks.length) return `hunk ${hunks.length} has more lines than its header counts, at ${at}`;
    return `${at} is not part of a unified diff; a diff is @@ hunks, optionally after its file header lines`;
  }
  const early = ended();
  if (early) return early;
  if (!hunks.length) return "a unified diff needs at least one @@ hunk";
  return { lines, hunks };
}
