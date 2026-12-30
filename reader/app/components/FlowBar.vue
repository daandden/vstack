<script setup lang="ts">
import { Button } from "@ui-sdk/vue/button";
import { useResizeObserver } from "@vueuse/core";
import { goTo, openDocument, singleKeys } from "~/composables/navigation";
import type { Flow, ReaderPage } from "~/utils/flow";

const { flow, page } = defineProps<{ flow: Flow; page: ReaderPage }>();
const bar = useTemplateRef<HTMLElement>("bar");
function measureBar() {
  document.documentElement.style.setProperty("--bar", `${bar.value!.offsetHeight}px`);
}
useResizeObserver(bar, measureBar);
onUnmounted(() => document.documentElement.style.removeProperty("--bar"));
onMounted(() => {
  measureBar();
  try { singleKeys.value = localStorage.getItem("flow-reader:single-keys") !== "false"; } catch {}
});
function openWaiting(id: string) {
  history.pushState(null, "", `#${id}`);
  void goTo(id, true);
}
</script>

<template>
  <nav ref="bar" class="bar sticky inset-bs-0 z-1 [grid-column:1/-1]!" aria-label="Flow navigation">
    <div class="breadcrumbs">
      <ReaderLink href="#overview" :title="page.title" dir="auto">{{ page.title }}</ReaderLink>
      <span class="view-divider" aria-hidden="true">/</span>
      <span class="view-name" :title="page.view" dir="auto">{{ page.view }}</span>
    </div>
    <div class="bar-actions">
      <Button v-if="page.attention" class="needs-you" @click="openWaiting(page.attention.target)">{{ page.attention.label }}</Button>
      <BarMenu name="Stages" icon="i-lucide-layers-2" hotkey="m"><StagesMenu :flow="flow" /></BarMenu>
      <BarMenu name="Contents" icon="i-lucide-list" hotkey="g" :narrow="!!openDocument"><ContentsMenu :flow="flow" /></BarMenu>
      <BarMenu name="Reader" icon="i-lucide-sliders-horizontal"><ReaderSettings /></BarMenu>
    </div>
  </nav>
</template>

<style>
.bar, .breadcrumbs, .bar-actions { display: flex; align-items: center; gap: var(--spacing-2); }
.bar {
  justify-content: space-between;
  align-items: flex-start;
  padding-block: 6px;
  padding-inline: var(--spacing-gutter) calc(var(--spacing-gutter) - var(--spacing-1));
  background: var(--color-mantle);
  white-space: nowrap;
}
.breadcrumbs { align-items: baseline; padding-block: 2px; }
.view-name { overflow: hidden; text-overflow: ellipsis; }
.breadcrumbs a {
  font-weight: var(--font-weight-semibold);
  color: var(--color-text);
  white-space: normal;
  overflow-wrap: anywhere;
  text-wrap: wrap;
  max-block-size: 35dvh;
  overflow-y: auto;
}
.view-divider { color: var(--color-subtext0); }
.bar-actions { flex: none; gap: 6px; }
.needs-you {
  padding-inline: 10px;
  margin-inline-end: var(--spacing-1);
  font-size: var(--text-small);
  line-height: var(--leading-body);
  border-radius: 99px;
  color: var(--color-peach-text);
  background: var(--color-surface0);
  cursor: pointer;
}
@media (hover: hover) and (pointer: fine) {
  .needs-you:hover { background: var(--color-surface1); }
}
@media (width <= 560px) {
  .bar { gap: 6px; }
  .view-divider, .view-name { display: none; }
}
</style>
