<script setup lang="ts">
import type { questionFor } from "~/utils/question";

const { groups } = defineProps<{ groups: ReturnType<typeof questionFor>["figures"] }>();
</script>

<template>
  <template v-for="group in groups" :key="group.id">
    <figure v-if="group.pair" class="pair">
      <div class="sides">
        <div v-for="side in group.pair" :key="side.figure.id" class="side">
          <strong>{{ side.label }}</strong>
          <div class="sample" data-figure-node :data-problem="side.problem || undefined">
            <QuestionFigure :figure="side.figure" :caption-in-row="!!group.caption" />
            <div v-if="side.note" v-html="inline(side.note)" />
          </div>
        </div>
      </div>
      <figcaption v-if="group.caption" v-html="inline(group.caption)" />
    </figure>
    <figure v-else class="single">
      <QuestionFigure :figure="group.figure" :caption-in-row="!!group.caption" :note="group.note" />
      <figcaption v-if="group.caption"><span v-html="inline(group.caption)" /><template v-if="group.note">{{ " " }}<span v-html="inline(group.note)" /></template></figcaption>
    </figure>
  </template>
</template>

<style scoped>
.single, .pair { margin-block: var(--spacing-1); }
.pair, .side, .single { display: grid; gap: 6px; }
.single :deep(img) { background: transparent; }
.sides { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--spacing-6); padding: var(--spacing-4); background: var(--color-base); border-radius: 6px; }
.side { grid-template-rows: auto 1fr; }
.side strong { font-weight: var(--font-weight-semibold); }
.sample { padding: var(--spacing-2) var(--spacing-3); text-align: center; background: var(--color-mantle); border: 1px solid var(--color-surface1); border-radius: 6px; }
.sample[data-problem] { border-color: var(--color-red); }
.sample :deep(.decision-visual) { background: transparent; padding: 0; justify-items: center; }
figcaption { font-size: var(--text-small); line-height: var(--leading-small); color: var(--color-subtext0); }
@media (width <= 560px) {
  .sides { grid-template-columns: minmax(0, 1fr); padding: var(--spacing-3); gap: 18px; }
}
</style>
