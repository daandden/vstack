<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
const { flow, observations } = useReaderState();

const f = computed(() => flow.value!);
const p = computed(() => f.value.progress);
const stageLabel = (id: string) => f.value.stage.get(id)?.label ?? id;
const lists = computed(() => f.value.progressLists);
const verdict = computed(() => {
  const v = p.value;
  if (v.complete) return v.delivery ? "Complete: every task is settled and the requested End state is reached." : "Complete: every task is settled; this Flow delivers no commit or PR.";
  const why: string[] = [];
  if (!v.tasks.length) why.push("no tasks recorded");
  const { tasksLeft, blockersLeft } = lists.value;
  if (tasksLeft) why.push(`${tasksLeft} ${tasksLeft === 1 ? "task" : "tasks"} left`);
  if (blockersLeft) why.push(`${blockersLeft} open ${blockersLeft === 1 ? "blocker" : "blockers"}`);
  if (v.delivery === undefined) why.push("End state not chosen");
  else if (!v.end_state_met) why.push("requested End state not reached");
  return `Not complete: ${why.join(", ")}.`;
});
const taskLine = computed(() => {
  const { done, work, active, blocked, skipped } = lists.value;
  return [`${done} of ${work} done`, ...(active ? [`${active} active`] : []), ...(blocked ? [`${blocked} blocked`] : []), ...(skipped ? [`${skipped} skipped or not applicable`] : [])].join(", ");
});
const blockerText = (id: string) => lists.value.blockers.get(id)?.text ?? id;
const KINDS: Record<string, string> = { git: "Git", ci: "CI", "code-host": "Code host" };
</script>

<template>
  <section id="progress" class="progress" data-stop aria-label="Authored progress" :data-complete="p.complete ? '' : undefined">
    <ReaderFold id="progress-reached-evidence" :label="`Wanted end: ${!p.requested ? 'not chosen' : p.requested.value === 'none' ? 'none' : END_LABELS[p.requested.value]?.toLowerCase()}`"
      :count="p.requested?.value === 'none' ? 'does not apply' : p.reached ? END_LABELS[p.reached.value] : 'not reached'">
      <p>{{ verdict }} {{ taskLine }}. {{ p.stages.finished }} of {{ p.stages.total }} Stages finished.</p>
      <p v-for="[label, stamp] in [['Requested', p.requested], ['Reached', p.reached]] as const" :key="label">
        <template v-if="stamp">{{ label }} {{ formatTime(stamp.time) }}, <ReaderLink :href="`#${stamp.stage}`">{{ stageLabel(stamp.stage) }}</ReaderLink></template>
      </p>
      <ul v-if="p.reached?.evidence.length" class="bullets"><li v-for="e in p.reached.evidence" :key="e" v-html="inline(e)" /></ul>
    </ReaderFold>
    <ol v-if="p.tasks.length" class="tasks list-none">
      <li v-for="t in p.tasks" :key="t.id" :data-task="t.state" :data-blocked="t.blocked_by.length ? '' : undefined">
        <ReaderFold :id="`${t.id}-evidence`" :toggle-id="t.id" reveal-on-link :label="t.title" :count="t.blocked_by.length ? `blocked: ${t.blocked_by.map(blockerText).join('; ')}` : TASK_LABELS[t.state]?.toLowerCase()" :state="t.blocked_by.length ? 'unresolved' : t.state">
          <p class="quiet">Reported {{ formatTime(t.updates.at(-1)!.time) }}, <ReaderLink :href="`#${t.updates.at(-1)!.stage}`">{{ stageLabel(t.updates.at(-1)!.stage) }}</ReaderLink></p>
          <p v-for="id in t.blocked_by" :key="id">Blocked: <ReaderLink :href="`#${f.waiting.covering.get(id)?.id ?? id}`">{{ blockerText(id) }}</ReaderLink></p>
          <p v-if="t.reason" v-html="inline(t.reason)" />
          <ul v-if="t.evidence.length" class="bullets"><li v-for="e in t.evidence" :key="e" v-html="inline(e)" /></ul>
          <ul v-if="lists.resolvedByTask.has(t.id)" class="bullets">
            <li v-for="b in lists.resolvedByTask.get(t.id)" :key="b.id"><span class="label">Blocker resolved</span> <span v-html="inline(b.resolved!.text)" /> <span class="quiet">Was: <span v-html="inline(b.text)" /></span></li>
          </ul>
        </ReaderFold>
      </li>
    </ol>
    <div v-if="p.prs.length || p.checks.length">
      <h3 class="overview-label">Pull requests and checks · reported by the agent</h3>
      <ReaderFold v-for="pr in p.prs" :key="pr.id" :id="`${pr.id}-details`" :toggle-id="pr.id" reveal-on-link :label="pr.title ?? pr.url" :count="PR_LABELS[pr.state]?.toLowerCase()" state-dot :data-pr="pr.state">
        <ReaderLink :href="pr.url">Open pull request →</ReaderLink>
        <p class="quiet">Reported {{ formatTime(pr.reported.time) }}, <ReaderLink :href="`#${pr.reported.stage}`">{{ stageLabel(pr.reported.stage) }}</ReaderLink></p>
      </ReaderFold>
      <ReaderFold v-for="check in p.checks" :key="check.id" :id="`${check.id}-evidence`" :toggle-id="check.id" reveal-on-link :label="check.name" :count="CHECK_LABELS[check.outcome]?.toLowerCase()" state-dot :data-check="check.outcome">
        <p class="quiet">Reported {{ formatTime(check.reported.time) }}, <ReaderLink :href="`#${check.reported.stage}`">{{ stageLabel(check.reported.stage) }}</ReaderLink></p>
        <ul v-if="check.evidence.length" class="bullets"><li v-for="e in check.evidence" :key="e" v-html="inline(e)" /></ul>
      </ReaderFold>
    </div>
  </section>
  <section id="observations" data-stop aria-label="Read-only observations">
    <h3 class="overview-label">Pull requests and checks · seen outside the Flow</h3>
    <p v-if="!observations" class="quiet">Not observed yet.</p>
    <ul v-else class="list-none">
      <li v-for="(o, kind) in observations" :key="kind" :data-observation="o.status">
        <ReaderFold :id="`observation-${kind}-details`" :toggle-id="`observation-${kind}`" reveal-on-link :label="KINDS[kind] ?? kind" :count="o.status">
          <p class="quiet">{{ o.provenance.adapter }} · {{ o.provenance.source }}<template v-if="o.observed_at"> · observed <time :datetime="o.observed_at">{{ o.observed_at }}</time></template><template v-if="o.attempted_at"> · attempted {{ o.attempted_at }}</template></p>
          <p v-if="o.reason">{{ o.reason }}</p>
        </ReaderFold>
        <ul v-if="o.records.length" class="list-none ps-[var(--indent)]">
          <li v-for="(rec, i) in o.records" :key="i" class="flex justify-between gap-2"><ReaderLink v-if="rec.url" :href="rec.url">{{ rec.name }}</ReaderLink><span v-else>{{ rec.name }}</span><small>{{ rec.state }}</small></li>
        </ul>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.progress { display: flex; flex-direction: column; gap: var(--spacing-1); color: var(--color-subtext1); }
.tasks { order: -1; }
#observations { margin-block: var(--spacing-3) var(--spacing-2); }
</style>
