<script setup lang="ts">
import { startReader, useReaderState } from "~/composables/reader";
import { applyReaderUpdate, captureReadingPlace, followPickers, restoreReadingPlace, goTo, onClick, onFocusIn, onFocusOut, onHashChange, onKey, onScroll, stageCards, tab } from "~/composables/navigation";
import { finishReaderRestore, onReaderReload, readReloadState } from "~/composables/reload";
const { flow, failure, update, pickers } = useReaderState();
const page = computed(() => flow.value && pageFor(flow.value, tab.value, stageCards.get(tab.value), failure.value, pickers.value, update.value));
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
    <ReaderOpening v-if="!flow" :failure="failure" />
    <template v-else-if="page">
      <FlowBar :page="page" :flow="flow" />
      <main id="reading" class="grid" :class="{ compact: page.compact, lifecycle: page.lifecycle }" aria-label="Flow content">
        <FlowCatchUp :page="page" :update="page.update" />
        <FlowOverview :dated="!page.shippedInStatus" />
        <StagePanel v-for="st in flow.stages" :key="st.id" :stage="st" :separate-result="st.id === tab ? page.separateResult : undefined" />
        <section id="topics" class="topics-view" data-tab="topics" :hidden="tab !== 'topics'" aria-label="Topic notes">
          <TopicLinks :flow="flow" />
          <section v-if="flow.topicHistory.length" id="topics-historical" class="topics-history" aria-label="Older entries">
            <h2 v-if="page.historicalHeading" class="quiet font-normal [font-family:inherit]">{{ page.historicalHeading }}</h2>
            <ReaderFold v-for="{ block, label } in flow.topicHistory" :id="`${block.id}-row`" :key="block.id" :label="label" class="historical-note">
              <template #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
              <ReadingEntry :block="block" row-content />
            </ReaderFold>
          </section>
        </section>
      </main>
    </template>
  </div>
</template>

<style scoped>
#reading { gap: var(--section-gap); padding-block-start: var(--frame-start); overflow-anchor: none; }
#reading.compact { padding-block-start: var(--spacing-3); }
#reading.compact:not(.lifecycle, :has(.catch-up [data-state="failed"])) { gap: var(--spacing-2); }
.compact .catch-up { gap: var(--spacing-2); }
.topics-view:not([hidden]) { display: grid; gap: var(--spacing-3); min-block-size: 1lh; }
.topics-history { display: grid; gap: var(--spacing-1); }
.historical-note :deep(.fold-label) { color: var(--color-text); }
.historical-note .arrow { inline-size: 10px; color: var(--color-subtext0); }
</style>
