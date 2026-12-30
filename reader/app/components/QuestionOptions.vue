<script setup lang="ts">
import type { questionFor } from "~/utils/question";

const { options } = defineProps<{ options: ReturnType<typeof questionFor>["options"] }>();
</script>

<template>
  <ol aria-label="Choices" class="choices">
    <li v-for="option in options" :key="option.letter" class="choice" :data-picked="option.picked ? '' : undefined">
      <span class="choice-key" aria-hidden="true">{{ option.letter }}</span>
      <div class="option-body">
        <h3 class="choice-label"><span v-html="inline(option.title)" /><span v-if="option.recommended" class="tag text-flow-mauve">{{ " " }}recommended</span><span v-if="option.picked" class="sr-only">your pick</span></h3>
        <p><span v-html="inline(option.does)" /><template v-if="option.recommended">{{ " " }}<span v-html="inline(option.recommended)" /></template></p>
        <div v-for="(points, name) in { Pros: option.gains, Cons: option.costs }" :key="name" class="tradeoff" :class="{ pros: name === 'Pros' }">
          <span>{{ name }}</span>
          <div class="points"><p v-for="(point, i) in points" :key="i" v-html="inline(point)" /></div>
        </div>
        <OptionPreview v-if="option.preview" :preview="option.preview" />
      </div>
    </li>
  </ol>
</template>

<style scoped>
.choices { display: grid; gap: var(--spacing-4); margin-block-start: var(--spacing-2); list-style: none; padding: 0; }
.choice { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: var(--spacing-2); }
.choice-key {
  margin-block-start: 1px; block-size: 18px; border-radius: var(--radius-sm); background: var(--color-surface0);
  font-size: var(--text-small); line-height: 18px; font-weight: var(--font-weight-semibold); text-align: center;
}
[data-picked] > .choice-key { color: var(--color-mantle); background: var(--color-yellow); }
.option-body { display: grid; gap: var(--spacing-1); min-inline-size: 0; }
.choice-label { font: inherit; font-weight: var(--font-weight-semibold); text-wrap: wrap; }
.tag { margin-inline-start: calc(var(--spacing-2) - 1ch); font-size: var(--text-small); white-space: nowrap; }
.tradeoff { display: grid; grid-template-columns: 4ch minmax(0, 1fr); column-gap: 1.5ch; margin-block-start: var(--spacing-1); }
.tradeoff > span { font-size: var(--text-small); color: var(--color-subtext0); }
.pros > span { color: var(--color-green-text); }
.points { display: grid; gap: 3px; white-space: pre-wrap; }
</style>
