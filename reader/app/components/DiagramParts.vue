<script setup lang="ts">
import type { DiagramGroup } from "~/utils/diagram-parts";

defineProps<{ groups: DiagramGroup[] }>();
</script>

<template>
  <div class="paths">
    <template v-for="group in groups" :key="group.id">
      <strong v-if="group.title">{{ group.title }}</strong>
      <ol :class="{ notes: group.notes }">
        <li v-for="part in group.parts" :key="part.id">
          <div class="part" :data-figure-node="group.notes ? undefined : ''" :data-role="part.role">
            <span>{{ part.label }}</span>
            <span v-if="part.detail" class="detail">{{ part.detail }}</span>
            <span v-for="(branch, i) in part.branches" :key="i" class="detail">→ {{ branch }}</span>
          </div>
          <div v-if="part.next" class="arrow" :class="{ labelled: part.next.text, dashed: part.next.dashed }" :data-role="part.next.role">{{ part.next.text }}</div>
        </li>
      </ol>
    </template>
  </div>
</template>

<style scoped>
.paths { display: grid; gap: var(--spacing-3); text-wrap: wrap; overflow-wrap: anywhere; }
strong, .part > :first-child { font-weight: var(--font-weight-semibold); }
ol { list-style: none; }
.paths ol:not(.notes) li:has(> .part:last-child) + li { margin-block-start: 18px; }
.part { display: grid; background: var(--color-mantle); border: 1px solid var(--ink, var(--color-surface1)); border-radius: 6px; padding: var(--spacing-2) var(--spacing-3); }
.detail { color: var(--color-subtext0); }
[data-role="ok"] { --ink: var(--color-green); }
[data-role="bad"] { --ink: var(--color-red); }
[data-role="changed"] { --ink: var(--color-blue); }
[data-role="warn"] { --ink: var(--color-yellow-text); }
[data-role="actor"] { --ink: var(--color-pink); }
[data-role="store"] { --ink: var(--color-teal); }
[data-role="external"] { --ink: var(--color-peach); }
[data-role="focus"] { --ink: var(--color-mauve); }
.arrow { --axis: 50%; min-block-size: 26px; position: relative; font-size: var(--text-small); color: var(--color-subtext0); }
.labelled { --axis: 14px; padding: var(--spacing-2) 0 var(--spacing-2) 28px; line-height: var(--leading-small); }
.arrow::before, .arrow::after { content: ""; position: absolute; inset-inline-start: var(--axis); border-color: var(--ink, currentColor); }
.arrow::before { inset-block: 0 1px; border-inline-start-width: 1.5px; border-inline-start-style: solid; }
.dashed::before { border-inline-start-style: dashed; }
.arrow::after { inset-block-end: 2px; width: 7px; height: 7px; border-style: solid; border-width: 0 1.5px 1.5px 0; translate: -3px 0; rotate: 45deg; }
.notes li + li { margin: 0; }
.notes .part { border: 0; padding: var(--spacing-1) var(--indent); padding-inline-end: 0; background: transparent; }
.notes .part > :first-child { font-weight: normal; }
.notes .detail { padding-inline-start: var(--indent); position: relative; }
.notes .detail::before { content: ""; position: absolute; inset: 8px auto auto 0; border-radius: 50%; width: 6px; height: 6px; background: var(--color-subtext0); }
</style>
