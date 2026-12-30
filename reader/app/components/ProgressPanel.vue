<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
import { readingAge, useReadingClock } from "~/composables/reading-clock";
import type { Observations } from "~/utils/flow";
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
const blockers = computed(() => p.value.blockers.filter(b => !f.value.waiting.covered.has(b.id)).map(blocker => ({
  blocker, tasks: [...new Set(blocker.tasks)].flatMap(id => lists.value.tasks.get(id) ?? []),
})));
const kinds = { "code-host": "Code host", ci: "CI", git: "Git" } as const;
const checksAndPRs = ["code-host", "ci"] as const;
const now = useReadingClock();
const git = computed(() => observations.value?.git);
const gitBranch = computed(() => git.value?.records[0]);
const gitTree = computed(() => git.value?.records[1]);
const observedAt = computed(() => {
  const dates = checksAndPRs.map(kind => observations.value?.[kind]?.observed_at).filter((at): at is string => !!at);
  return dates.sort().at(-1);
});
const observedAge = computed(() => readingAge(Date.parse(observedAt.value ?? ""), now.value)?.replace(/ minutes? ago$/, " min ago"));
const sourceStatusRows = computed(() => (Object.keys(kinds) as (keyof Observations)[])
  .filter(kind => observations.value?.[kind] && (observations.value[kind].status !== "current" || !observations.value[kind].records.length)));
function observationState(source: Observations[keyof Observations]) {
  if (source.status === "unavailable") return "could not be read";
  if (source.status === "unknown") {
    if (source.provenance.adapter === "none") return "not set up";
    return source.observed_at ? "none observed" : "not seen yet";
  }
  return source.status === "current" ? "none observed" : source.status;
}
function provenance(kind: keyof Observations) {
  const source = observations.value?.[kind];
  if (!source) return;
  return [source.provenance.adapter, source.provenance.source, source.observed_at && `observed ${source.observed_at}`].filter(Boolean).join(" · ");
}
</script>

<template>
  <section id="progress" class="progress" data-stop aria-label="Authored progress" :data-complete="p.complete ? '' : undefined">
    <ReaderFold id="progress-reached-evidence" :label="`Wanted end: ${!p.requested ? 'not chosen' : p.requested.value === 'none' ? 'none' : inlineEndLabel(p.requested.value)}`"
      :count="p.requested?.value === 'none' ? 'does not apply' : p.reached ? END_LABELS[p.reached.value] : 'not reached'" :state="p.reached ? 'finished' : 'not-started'" class="progress-detail">
      <p>{{ verdict }} {{ taskLine }}. {{ p.stages.finished }} of {{ p.stages.total }} Stages finished.</p>
      <p v-for="[label, stamp] in [['Requested', p.requested], ['Reached', p.reached]] as const" :key="label">
        <template v-if="stamp">{{ label }} {{ formatTime(stamp.time) }}, <ReaderLink :href="`#${stamp.stage}`">{{ stageLabel(stamp.stage) }}</ReaderLink></template>
      </p>
      <ul v-if="p.reached?.evidence.length" class="bullets"><li v-for="e in p.reached.evidence" :key="e" v-html="inline(e)" /></ul>
    </ReaderFold>
    <ReaderFold v-for="{ blocker, tasks } in blockers" :id="`${blocker.id}-details`" :key="blocker.id" :toggle-id="blocker.id" reveal-on-link :label="blocker.text"
      :count="blocker.resolved ? 'cleared' : 'blocked'" :state="blocker.resolved ? 'cleared' : 'unresolved'" class="progress-detail">
      <dl class="blocker-details">
        <dt>{{ blocker.resolved ? "Waited for" : "Waiting for" }}</dt><dd v-html="inline(blocker.text)" />
        <template v-if="blocker.resolved"><dt>Cleared by</dt><dd v-html="inline(blocker.resolved.text)" /></template>
        <template v-else-if="blocker.user"><dt>Steps</dt><dd><ReaderLink :href="`#${blocker.id}-action`">{{ blocker.user.title }}</ReaderLink></dd></template>
        <template v-if="tasks.length"><dt>Holds up</dt><dd><template v-for="(task, i) in tasks" :key="task.id">{{ i ? ", " : "" }}<ReaderLink :href="`#${task.id}`">{{ task.title }}</ReaderLink></template></dd></template>
        <dt>Reported</dt><dd>By the agent, <time :datetime="blocker.opened" :title="eventTime(blocker.opened)">{{ readingAge(Date.parse(blocker.opened), now) }}</time></dd>
      </dl>
    </ReaderFold>
    <ol v-if="p.tasks.length" class="tasks list-none">
      <li v-for="t in p.tasks" :key="t.id" :data-task="t.state" :data-blocked="t.blocked_by.length ? '' : undefined">
        <ReaderFold :id="`${t.id}-evidence`" :toggle-id="t.id" reveal-on-link :label="t.title" :count="t.blocked_by.length ? `blocked: ${t.blocked_by.map(blockerText).join('; ')}` : TASK_LABELS[t.state]?.toLowerCase()" :state="t.blocked_by.length ? 'unresolved' : t.state" class="progress-detail">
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
  </section>
  <section id="observations" data-stop aria-label="Delivery observations and reports">
    <h3 class="overview-label progress-source">Pull requests and checks · seen outside the Flow <time v-if="observedAt && observedAge" :datetime="observedAt">{{ observedAge }}</time></h3>
    <p v-if="!observations" class="quiet">Not observed yet.</p>
    <ul class="list-none" aria-label="Pull requests and checks" role="list">
      <template v-for="kind in checksAndPRs" :key="kind">
        <li v-for="(rec, i) in observations?.[kind]?.records" :key="i" class="observation-row" :title="provenance(kind)"
          :id="i === 0 && observations?.[kind]?.status === 'current' ? `observation-${kind}-details` : undefined">
          <span v-if="i === 0 && observations?.[kind]?.status === 'current'" :id="`observation-${kind}`" class="observation-anchor" />
          <ReaderLink v-if="rec.url" :href="rec.url">{{ rec.name }} <span aria-hidden="true">→</span></ReaderLink><span v-else>{{ rec.name }}</span>
          <small :data-pr="kind === 'code-host' ? rec.state : undefined" :data-check="kind === 'ci' ? rec.state : undefined">
            <span class="state-dot" aria-hidden="true" />{{ rec.state }}
          </small>
        </li>
      </template>
      <li v-for="pr in p.prs" :key="pr.id" :data-pr="pr.state">
        <ReaderFold :id="`${pr.id}-details`" :toggle-id="pr.id" reveal-on-link :label="pr.title ?? pr.url" :count="`${PR_LABELS[pr.state]?.toLowerCase()} · reported by the agent`" state-dot>
          <ReaderLink :href="pr.url">Open pull request →</ReaderLink>
          <p class="quiet">Reported {{ formatTime(pr.reported.time) }}, <ReaderLink :href="`#${pr.reported.stage}`">{{ stageLabel(pr.reported.stage) }}</ReaderLink></p>
        </ReaderFold>
      </li>
      <li v-for="check in p.checks" :id="check.evidence.length ? undefined : `${check.id}-evidence`" :key="check.id" :data-check="check.outcome">
        <ReaderFold v-if="check.evidence.length" :id="`${check.id}-evidence`" :toggle-id="check.id" reveal-on-link :label="check.name" :count="`${CHECK_LABELS[check.outcome]?.toLowerCase()} · reported by the agent`" state-dot>
          <p class="quiet">Reported {{ formatTime(check.reported.time) }}, <ReaderLink :href="`#${check.reported.stage}`">{{ stageLabel(check.reported.stage) }}</ReaderLink></p>
          <ul class="bullets"><li v-for="e in check.evidence" :key="e" v-html="inline(e)" /></ul>
        </ReaderFold>
        <div v-else :id="check.id" class="observation-row" data-stop :title="`Reported ${formatTime(check.reported.time)}, ${stageLabel(check.reported.stage)}`">
          <span>{{ check.name }}</span>
          <small><span class="state-dot" aria-hidden="true" />{{ CHECK_LABELS[check.outcome]?.toLowerCase() }} · reported by the agent</small>
        </div>
      </li>
      <li v-if="gitBranch" id="observation-git-details" class="observation-row" :title="`${gitBranch.state} · ${provenance('git')}`">
        <span id="observation-git">Git · {{ gitBranch.name }} at {{ gitBranch.state.slice(0, 7) }}</span>
        <small v-if="gitTree" class="tree-status">tracked files {{ gitTree.state }}</small>
      </li>
      <li v-for="kind in sourceStatusRows" :key="kind" :data-observation="observations?.[kind]?.status">
        <ReaderFold :id="gitBranch && kind === 'git' ? 'observation-git-status' : `observation-${kind}-details`"
          :toggle-id="gitBranch && kind === 'git' ? undefined : `observation-${kind}`" reveal-on-link :label="kinds[kind]"
          :count="observationState(observations![kind])" :state="observations![kind].status === 'unavailable' ? 'failed' : 'unknown'" class="progress-detail">
          <p class="quiet">{{ provenance(kind) }}<template v-if="observations?.[kind]?.attempted_at"> · attempted {{ observations[kind].attempted_at }}</template></p>
          <p v-if="observations?.[kind]?.reason">{{ observations[kind].reason }}</p>
        </ReaderFold>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.progress { display: flex; flex-direction: column; color: var(--color-subtext1); }
.tasks { order: -1; }
.progress-detail :deep([data-slot="collapsible-trigger"]) { padding-inline-start: var(--indent); }
.progress-detail :deep([data-slot="collapsible-trigger"] > .fold-label) { color: var(--color-subtext1); }
.progress-detail :deep(.fold-chevron) { display: none; }
.blocker-details { display: grid; grid-template-columns: min(7rem, 32%) minmax(0, 1fr); row-gap: var(--spacing-1); align-items: baseline; overflow-wrap: anywhere; }
.blocker-details > dt { color: var(--color-subtext0); font-size: var(--text-small); }
.blocker-details time { color: inherit; font: inherit; }
#observations { margin-block: var(--spacing-3) var(--spacing-2); padding-inline-start: var(--indent); }
#observations .progress-source { margin: 0; line-height: var(--spacing-control); }
.observation-row { position: relative; display: flex; align-items: center; justify-content: space-between; gap: var(--spacing-2); min-block-size: var(--spacing-control); color: var(--color-subtext1); }
.observation-row > a { color: inherit; }
.observation-anchor { position: absolute; inset-block-start: 0; }
.observation-row small { display: inline-flex; align-items: center; gap: 6px; max-inline-size: 50%; text-align: end; font-size: var(--text-small); color: var(--color-subtext1); }
.observation-row > .tree-status { color: var(--color-subtext0); }
.observation-row .state-dot { flex: none; }
</style>
