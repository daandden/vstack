<script setup lang="ts">
import { Button } from "@ui-sdk/vue/button";
import { goTo, jumpOpen, mapOpen, mapTab, stageCards, tab } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";
import { stageWorkName } from "~/utils/flow";

const { flow } = useReaderState();
const f = computed(() => flow.value!);
const view = computed(() => {
  const stage = f.value.stage.get(tab.value);
  return stage ? stageWorkName(f.value, stage) : tab.value === "topics" ? "Topics" : "Overview";
});
const pill = computed(() => {
  const id = stageCards.get(tab.value) ?? f.value.stageEntries.get(tab.value)?.openEntry?.id;
  const rank = id ? f.value.waiting.rank.get(id) : undefined;
  return `Needs you · ${rank === undefined ? f.value.waiting.count : `${rank + 1} of ${f.value.waiting.count}`}`;
});
function oldest() {
  const id = f.value.waiting.oldest?.q.id;
  if (!id) return;
  history.pushState(null, "", `#${id}`);
  void goTo(id, true);
}
function openMap() {
  mapTab.value = "stages";
  mapOpen.value = true;
}
</script>

<template>
  <nav class="bar sticky inset-bs-0 z-1 [grid-column:1/-1]!" aria-label="Flow navigation">
    <div class="breadcrumbs">
      <a href="#overview" :title="f.flow.title" dir="auto">{{ f.flow.title }}</a>
      <span class="breadcrumb-divider" aria-hidden="true">/</span>
      <span class="view-name" :title="view" dir="auto">{{ view }}</span>
    </div>
    <div class="bar-actions">
      <Button v-if="f.waiting.count" data-state="waiting" data-reader-button="normal" class="needs-you" @click="oldest">
        <span class="state-dot" aria-hidden="true" /><span>{{ pill }}</span>
      </Button>
      <Button id="flow-stages" data-reader-button="quiet" aria-label="Stages" title="Stages (m)" aria-haspopup="dialog" aria-keyshortcuts="m" @click="openMap">
        <span class="i-lucide-layers size-[1em]" aria-hidden="true" />
      </Button>
      <Button id="flow-jump" data-reader-button="quiet" aria-label="Jump" title="Jump (g)" aria-haspopup="dialog" aria-keyshortcuts="g" @click="jumpOpen = true">
        <span class="i-lucide-list size-[1em]" aria-hidden="true" />
      </Button>
    </div>
  </nav>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-2);
  block-size: var(--bar);
  padding-inline: var(--spacing-gutter) 12px;
  background: var(--color-base);
  border-block-end: 1px solid var(--color-surface0);
  white-space: nowrap;
}
.breadcrumbs, .bar-actions { display: flex; align-items: center; }
.breadcrumbs { gap: var(--spacing-2); min-inline-size: 36px; }
.breadcrumbs a, .view-name { overflow: hidden; text-overflow: ellipsis; }
.breadcrumbs a { min-inline-size: 24px; font-weight: var(--font-weight-semibold); color: var(--color-text); }
.breadcrumb-divider { color: var(--color-overlay0); font-size: var(--text-small); }
.view-name { color: var(--color-subtext1); }
.bar-actions { flex: none; gap: var(--spacing-1); }
.bar-actions > [data-reader-button="quiet"] { inline-size: 24px; min-block-size: 24px; padding-inline: 0; }
.bar-actions > .needs-you {
  min-block-size: 22px;
  margin-inline-end: var(--spacing-1);
  padding-inline: var(--spacing-2);
  gap: 6px;
  font-size: var(--text-small);
  line-height: var(--leading-small);
  border: 0;
  border-radius: 11px;
  background: var(--color-surface0);
}
.bar-actions > .needs-you:hover { background: var(--color-surface1); }
@media (width < 520px) { .bar { padding-inline: var(--spacing-3); } }
</style>
