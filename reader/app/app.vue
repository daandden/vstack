<script setup lang="ts">
import { startReader, useReaderState } from "~/composables/reader";
import { applyReaderUpdate, captureReadingPlace, restoreReadingPlace, goTo, onClick, onFocusIn, onFocusOut, onHashChange, onKey, onScroll, tab } from "~/composables/navigation";
import { startLearning } from "~/composables/learning";
import { finishReaderRestore, onReaderReload, readReloadState } from "~/composables/reload";
import type { AllTasks } from "#flow/host-api.ts";
const { flow, connection, failure, updateFailure } = useReaderState();
const initial = useRequestEvent()?.context.flowPage;
if (initial?.content) flow.value = flowOf(initial.content);
const tasks = useState<AllTasks | undefined>("all-tasks", () => initial?.tasks);
if (import.meta.client) history.scrollRestoration = "manual";

onReaderReload("place", captureReadingPlace);

useHead(() => ({ title: tasks.value ? "All tasks" : flow.value ? `Flow: ${flow.value.flow.title}` : "Flow" }));
useHead({ meta: [{ property: "csp-nonce", content: "none" }] });

const fragment = () => decodeURIComponent(location.hash.slice(1));
onMounted(() => {
  if (tasks.value) return;
  watch(flow, async (f) => {
    if (!f || arrived) return;
    arrived = true;
    startLearning(f.flow.id);
    await nextTick();
    if (!(await restoreReadingPlace(readReloadState("place")))) await goTo(fragment(), false);
    try { finishReaderRestore(); } catch {}
  }, { immediate: true });
  startReader(applyReaderUpdate);
  addEventListener("keydown", onKey);
  addEventListener("click", onClick);
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("hashchange", onHashChange);
  addEventListener("focusin", onFocusIn);
  addEventListener("focusout", onFocusOut);
});

let arrived = false;
</script>

<template>
  <div class="reader grid [grid-template-columns:minmax(var(--spacing-gutter),1fr)_min(100%_-_var(--spacing-gutter)*2,var(--container-content))_minmax(var(--spacing-gutter),1fr)] gap-y-2 pbe-6 [&>*]:[grid-column:2]">
    <AllTasksPage v-if="tasks" :initial="tasks" />
    <header v-else-if="!flow" class="bar [grid-column:1/-1]!"><strong>Flow</strong></header>
    <div v-if="!tasks && !flow && failure" class="reader-notice" role="alert">
      <p class="reader-notice-line" data-state="failed">
        <span class="state-dot" aria-hidden="true" />
        <span>This Flow could not be read: {{ failure }}.</span>
      </p>
      <p>The reader needs the running Local Flow host. Run any flow-page command, such as flow-page bound, to start it, then reload.</p>
    </div>
    <p v-else-if="!tasks && !flow" class="reader-notice" role="status">Loading the Flow from the Local Flow host…</p>
    <template v-else-if="flow">
      <FlowBar />
      <p v-if="connection === 'reconnecting'" class="reader-notice reader-notice-line" data-state="failed" role="status">
        <span class="state-dot" aria-hidden="true" />
        <span>The Local Flow host stopped answering. This page keeps what it showed and reconnects when the host is back.</span>
      </p>
      <p v-if="updateFailure" class="reader-notice reader-notice-line" data-state="in-progress" role="status">
        <span class="state-dot" aria-hidden="true" />
        <span>{{ updateFailure }}</span>
      </p>
      <main id="reading" class="grid" aria-label="Flow content">
        <FlowOverview />
        <StagePanel v-for="st in flow.stages" :key="st.id" :stage="st" />
        <section id="topics" class="topics-view" data-tab="topics" :hidden="tab !== 'topics'" aria-label="Topic notes">
          <TopicLinks :flow="flow" />
          <section v-if="flow.stageless.length" class="topics-history" aria-labelledby="topics-historical">
            <h2 id="topics-historical" class="quiet">Older entries, order not recorded</h2>
            <StageEntryRow v-for="b in flow.stageless" :key="b.id" :block="b" />
          </section>
        </section>
      </main>
    </template>
  </div>
</template>

<style scoped>
.reader-notice {
  display: grid;
  gap: var(--spacing-2);
  padding-block-start: var(--spacing-2);
  padding-inline: var(--spacing-4);
  color: var(--color-subtext1);
  overflow-wrap: anywhere;
}
.reader-notice-line { display: flex; align-items: start; gap: var(--spacing-2); text-wrap: wrap; }
.reader-notice-line > .state-dot { align-self: start; margin-block-start: calc((var(--leading-body) - 6px) / 2); }
.reader-notice-line > span:last-child { max-inline-size: 740px; }
.reader-notice > p:not(.reader-notice-line) { max-inline-size: 680px; text-wrap: wrap; }
.reader-notice + #reading { --reader-view-start: 0px; }
.topics-view:not([hidden]) { display: grid; gap: var(--spacing-3); padding: var(--reader-view-start, var(--spacing-2)) var(--spacing-4) 0; }
.topics-history { display: grid; gap: var(--spacing-1); }
</style>
