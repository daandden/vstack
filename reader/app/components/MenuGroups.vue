<script setup lang="ts">
import type { MenuGroup } from "~/utils/menus";

defineProps<{ groups: MenuGroup[]; current?: string; kind: "page" | "location" }>();
</script>

<template>
  <section v-for="group in groups" :key="group.name" class="menu-group" :aria-label="group.name">
    <div v-if="group.label" class="menu-heading">{{ group.label }}</div>
    <div v-for="row in group.rows" :key="row.id" class="menu-row" :class="{ linked: row.change }">
      <ReaderLink class="menu-link" :href="`#${row.id}`" :aria-current="current === row.id ? kind : undefined">
        <template v-if="row.number"><span class="menu-number">{{ row.number }}</span>{{ " " }}</template>
        <span class="menu-label"><span v-html="inlineLinkLabel(row.label)" /><template v-if="row.note">{{ " " }}<small>{{ row.note }}</small></template></span>
        <template v-if="row.outcome && !row.change">{{ " " }}<span class="menu-outcome" :class="{ quoted: row.quoted }" :data-state="row.state"><span v-if="row.state" class="state-dot" aria-hidden="true" /><span v-html="inlineLinkLabel(row.outcome)" /></span></template>
      </ReaderLink>
      <span v-if="row.change" class="menu-outcome" :data-state="row.state"><span class="state-dot" aria-hidden="true" />{{ row.outcome }} {{ row.change.text }} <ReaderLink :href="`#${row.change.id}`">{{ row.change.name }}</ReaderLink></span>
    </div>
  </section>
</template>

<style>
.menu-group:not(:first-child):not(:has(> .menu-heading)) { margin-block-start: var(--spacing-3); }
.menu-row {
  position: relative;
  display: grid;
  grid-template-columns: 1ch auto minmax(0, 1fr) minmax(0, 38%);
  column-gap: 1ch;
  align-items: baseline;
  min-block-size: var(--spacing-control);
  padding: 3px var(--spacing-2);
  border-radius: var(--radius-sm);
  overflow-wrap: anywhere;
}
.menu-link { display: grid; grid-template-columns: subgrid; grid-column: 1 / -1; align-items: baseline; color: var(--color-text); text-decoration: none; text-wrap: wrap; }
.linked > .menu-link { grid-column: 1 / 4; }
.menu-link::after { content: ""; position: absolute; inset: 0; }
.menu-link:focus-visible { outline: 1px solid transparent; }
.menu-row:has(> .menu-link:focus), .bar-menu:not(:has(.menu-link:focus)) .menu-row:has(> .menu-link[aria-current]) { background: var(--color-surface0); }
.menu-row:has(> .menu-link:focus) { outline: 1px solid var(--color-blue); outline-offset: -1px; }
@media (hover: hover) and (pointer: fine) {
  .menu-row:hover { background: var(--color-surface0); }
}
.menu-number { grid-column: 2; min-inline-size: 3.6ch; font-size: var(--text-small); color: var(--color-subtext0); }
.menu-label { grid-column: 2 / 4; }
.menu-number + .menu-label { grid-column: 3; }
.menu-label:last-child { grid-column-end: -1; }
.menu-label small { font-size: var(--text-small); line-height: var(--leading-small); color: var(--color-subtext0); display: inline-block; max-inline-size: 100%; }
.menu-row code { padding-inline: var(--spacing-1); }
.menu-outcome { grid-column: 4; padding-inline-start: calc(1ch + 13px); color: var(--color-subtext0); }
.menu-outcome:has(> .state-dot) { text-indent: -13px; }
.menu-outcome .state-dot { margin-inline-end: 6px; vertical-align: 2px; }
.menu-outcome > a { position: relative; z-index: 1; text-decoration: none; }
.menu-outcome:is([data-state="picked"], [data-state="written"], .quoted) { --state: var(--color-yellow-text); color: var(--color-text); }
.menu-outcome[data-state="unknown"] { --state: var(--color-subtext0); }
@media (width <= 560px) {
  .menu-row { grid-template-columns: 1ch auto minmax(0, 1fr); }
  .menu-link, .linked > .menu-link { grid-column: 1 / -1; }
  .menu-label { grid-column-end: -1; }
  .menu-outcome, .menu-number ~ .menu-outcome, .linked > .menu-outcome { grid-column: 3; padding-inline-start: 0; }
  .menu-link > .menu-label:nth-child(1) + .menu-outcome { grid-column: 2 / -1; }
  .menu-outcome:has(> .state-dot) { padding-inline-start: 13px; }
}
</style>
