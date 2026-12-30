<script setup lang="ts">
import { startReader, useReaderState } from "~/composables/reader";
import { applyReaderUpdate, captureReadingPlace, followPickers, restoreReadingPlace, goTo, onClick, onFocusIn, onFocusOut, onHashChange, onKey, onScroll, stageCards, tab } from "~/composables/navigation";
import { startLearning } from "~/composables/learning";
import { finishReaderRestore, onReaderReload, readReloadState } from "~/composables/reload";
const { flow, connection, failure, updateFailure, pickers } = useReaderState();
const page = computed(() => flow.value && pageFor(flow.value, tab.value, stageCards.get(tab.value), connection.value === "reconnecting", pickers.value));
const initial = useRequestEvent()?.context.flowPage;
if (initial?.content) flow.value = flowOf(initial.content);
if (initial?.presences) pickers.value = initial.presences;
if (import.meta.client) history.scrollRestoration = "manual";

onReaderReload("place", captureReadingPlace);

useHead(() => ({ title: flow.value ? `Flow: ${flow.value.flow.title}` : "Flow" }));
useHead({ meta: [{ property: "csp-nonce", content: "none" }] });

const fragment = () => decodeURIComponent(location.hash.slice(1));
onMounted(() => {
  watch(flow, async (f) => {
    if (!f || arrived) return;
    arrived = true;
    startLearning(f.flow.id);
    await nextTick();
    if (!(await restoreReadingPlace(readReloadState("place")))) await goTo(fragment(), false);
    try { finishReaderRestore(); } catch {}
  }, { immediate: true });
  startReader(applyReaderUpdate, followPickers);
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
  <div class="reader grid [grid-template-columns:minmax(var(--spacing-gutter),1fr)_min(100%_-_var(--spacing-gutter)*2,var(--container-content))_minmax(var(--spacing-gutter),1fr)] pbe-7 [&>*]:[grid-column:2]">
    <nav v-if="!flow" class="bar [grid-column:1/-1]!" aria-label="Flow navigation">
      <strong class="font-semibold">Flow</strong>
      <span class="quiet text-flow-subtext">{{ failure ? "cannot be read" : "loading" }}</span>
    </nav>
    <div v-if="!flow && failure" class="reader-notice" role="alert">
      <p class="reader-notice-line" data-state="failed">
        <span class="state-dot" aria-hidden="true" />
        <span>This Flow could not be read: {{ failure }}.</span>
      </p>
      <p>The reader needs the running Local Flow host. Run any flow-page command, such as flow-page bound, to start it, then reload.</p>
    </div>
    <p v-else-if="!flow" class="reader-notice" role="status">Loading the Flow from the Local Flow host…</p>
    <template v-else-if="page">
      <FlowBar :page="page" :flow="flow" />
      <main id="reading" class="grid" aria-label="Flow content">
        <FlowCatchUp :page="page" :update="updateFailure" />
        <FlowOverview />
        <StagePanel v-for="st in flow.stages" :key="st.id" :stage="st" />
        <section id="topics" class="topics-view" data-tab="topics" :hidden="tab !== 'topics'" aria-label="Topic notes">
          <TopicLinks :flow="flow" />
          <section v-if="flow.stageless.length" class="topics-history" aria-labelledby="topics-historical">
            <h2 id="topics-historical" class="quiet font-normal [font-family:inherit]">Older entries, order not recorded</h2>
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
  color: var(--color-subtext1);
  overflow-wrap: anywhere;
}
.reader-notice-line { display: flex; align-items: start; gap: var(--spacing-2); text-wrap: wrap; }
.reader-notice-line > .state-dot { align-self: start; margin-block-start: calc((var(--leading-body) - 6px) / 2); }
.reader-notice-line > span:last-child { max-inline-size: 740px; }
.reader-notice > p:not(.reader-notice-line) { max-inline-size: 680px; text-wrap: wrap; }
#reading { gap: var(--section-gap); padding-block-start: var(--frame-start); overflow-anchor: none; }
.topics-view:not([hidden]) { display: grid; gap: var(--spacing-3); }
.topics-history { display: grid; gap: var(--spacing-1); }
</style>
