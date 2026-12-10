<script setup lang="ts">
import { linesOf, markTrailing, parseDiff, type DiffLine } from "#flow/code.ts";
import type { CodeLocation } from "#flow/model.ts";
import type { ResultView } from "~/utils/flow";

const props = defineProps<{ e: ResultView["entries"][number] }>();
const tokens = (text: string) => markTrailing([{ text }]).map(t => t.kind ? `<span class="tok-${t.kind}">${esc(t.text)}</span>` : esc(t.text)).join("");
const loc = computed(() => props.e.location as CodeLocation);
const language = computed(() => props.e.language as string | undefined);
const kind = computed(() => (typeof props.e.code === "string" ? "Code" : "Diff"));

function line(ids: string[], cls: string, nums: { old?: number; new?: number }, inner: string, nl: string) {
  const data = `${nums.old !== undefined ? ` data-old="${nums.old}"` : ""}${nums.new !== undefined ? ` data-new="${nums.new}"` : ""}`;
  const [outer, ...rest] = ids;
  return `<span class="line ${cls}"${outer ? ` id="${outer}"` : ""}${data}>${rest.map((id) => `<span id="${id}">`).join("")}${inner}${nl}${rest.map(() => "</span>").join("")}</span>`;
}

const rendered = computed(() => {
  const e = props.e;
  if (typeof e.code === "string") {
    const code = e.code;
    const ls = linesOf(code);
    const first = loc.value.lines?.first;
    const html = ls.map((l, i) => {
      const n = first === undefined ? undefined : first + i;
      return line(n === undefined ? [] : [`${e.anchor}-L${n}`], "plain", { old: n }, tokens(l), i < ls.length - 1 || code.endsWith("\n") ? "\n" : "");
    }).join("");
    const where = loc.value.lines ? (loc.value.lines.first === loc.value.lines.last ? `line ${loc.value.lines.first}` : `lines ${loc.value.lines.first} to ${loc.value.lines.last}`) : "";
    return { html, where: esc(where) };
  }
  const diff = e.diff as string;
  const { lines } = parseDiff(diff) as { lines: DiffLine[] };
  let oldDigits = 1, newDigits = 1;
  const html = lines.map((l, i) => {
    if (l.old !== undefined) oldDigits = Math.max(oldDigits, String(l.old).length);
    if (l.new !== undefined) newDigits = Math.max(newDigits, String(l.new).length);
    const nl = i < lines.length - 1 || diff.endsWith("\n") ? "\n" : "";
    if (l.kind === "hunk") {
      return line([loc.value.hunks![l.hunk! - 1]!.anchor], "hunk", {}, esc(l.text), nl);
    }
    if (l.kind === "meta" || l.kind === "note") return line([], l.kind, {}, esc(l.text), nl);
    const body = l.text.slice(1);
    const mark = `<span class="mark">${esc(l.text[0] ?? "")}</span>`;
    if (l.kind === "del") return line([`${e.anchor}-L${l.old}`], "del", { old: l.old }, mark + tokens(body), nl);
    if (l.kind === "add") return line([`${e.anchor}-R${l.new}`], "add", { new: l.new }, mark + tokens(body), nl);
    return line([`${e.anchor}-L${l.old}`, `${e.anchor}-R${l.new}`], "ctx", { old: l.old, new: l.new }, mark + tokens(body), nl);
  }).join("");
  const hunks = loc.value.hunks!;
  const where = `${hunks.length} ${hunks.length === 1 ? "change" : "changes"} at ${hunks.map((h) => `<a href="#${h.anchor}">${h.new.count === 0 ? `removed at line ${h.old.start}` : h.new.count === 1 ? `line ${h.new.start}` : `lines ${h.new.start} to ${h.new.start + h.new.count - 1}`}</a>`).join(", ")}`;
  return { html, where, gutter: { oldDigits, newDigits } };
});
</script>

<template>
  <li :id="e.anchor" class="grid gap-1">
    <CorrectedContent :id="e.anchor" :notice="e">
    <p class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-small leading-[var(--leading-small)] text-flow-subtext">
      <span class="tabular-nums">{{ entryTag("code", e.id) }}</span>
      <strong class="text-body leading-body font-semibold text-flow-text">{{ loc.file }}</strong>
      <span class="[&_a]:[color:inherit]"><template v-if="kind === 'Diff'">diff · </template><span v-html="rendered.where" /></span>
      <span v-if="loc.revision">at <code>{{ loc.revision }}</code></span>
      <span v-if="kind === 'Code' && language"><template v-if="rendered.where">· </template>{{ language }}</span>
    </p>
    <div v-if="e.note" class="grid gap-1.5 text-flow-toned" v-html="prose(e.note as string)" />
    <CodeFrame :html="rendered.html" :kind="kind.toLowerCase()" :language="language" :diff-gutter="rendered.gutter" />
    <EntryAsks :questions="e.questions" />
    </CorrectedContent>
  </li>
</template>
