<script setup lang="ts">
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/vue/popover";
import { nextReadingIndex, openMenu, singleKeys, shortcutEligible } from "~/composables/navigation";
const { name, icon, hotkey } = defineProps<{ name: NonNullable<typeof openMenu.value>; icon: string; hotkey?: string }>();
function toggle(open: boolean) {
  if (open) openMenu.value = name;
  else if (openMenu.value === name) openMenu.value = undefined;
}
function firstRow() {
  const panel = document.querySelector(`[data-menu='${name}']`);
  return panel?.querySelector<HTMLElement>('[aria-current]') ?? panel?.querySelector<HTMLElement>('a[href], button');
}
function move(e: KeyboardEvent) {
  if (!shortcutEligible(e)) return;
  const by = (singleKeys.value && e.key === 'j') || e.key === 'ArrowDown' ? 1 : (singleKeys.value && e.key === 'k') || e.key === 'ArrowUp' ? -1 : 0;
  if (!by) return;
  const panel = e.currentTarget as HTMLElement;
  const rows = [...panel.querySelectorAll<HTMLElement>('a[href], button')];
  const target = rows[nextReadingIndex(rows.indexOf(document.activeElement as HTMLElement), rows.length, by)];
  if (target) { e.preventDefault(); target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest' }); }
}
</script>

<template>
  <Popover :open="openMenu === name" :modal="name === 'Stages'" @open-change="toggle">
    <PopoverTrigger :id="`flow-${name.toLowerCase()}`" class="menu-trigger" :aria-label="name" :title="hotkey ? `${name} (${hotkey})` : name" :aria-keyshortcuts="singleKeys ? hotkey : undefined">
      <span :class="icon" aria-hidden="true" />
    </PopoverTrigger>
    <PopoverContent class="bar-menu" :data-menu="name" :aria-label="name" anchor=".bar-actions" align="end" :side-offset="14" :collision-padding="12" :initial-focus="firstRow" @keydown="move"><slot /></PopoverContent>
  </Popover>
</template>

<style>
.menu-trigger { flex: none; display: grid; place-items: center; inline-size: 24px; block-size: 24px; border-radius: 4px; color: var(--color-subtext0); cursor: pointer; }
.menu-trigger span { inline-size: 14px; block-size: 14px; }
.menu-trigger[data-open] { color: var(--color-text); background: var(--color-surface0); }
.bar-menu { box-sizing: border-box; position: fixed; margin: 0; padding: 8px; inline-size: min(600px, calc(100vw - 24px)); max-block-size: calc(100dvh - 56px); overflow-y: auto; overscroll-behavior: contain; scroll-padding-block: 2px; border: 0; border-radius: 8px; box-shadow: inset 0 0 0 1px var(--color-surface0); background: var(--color-mantle); color: var(--color-text); white-space: normal; }
.bar-menu[data-menu='Stages'] { inline-size: min(640px, calc(100vw - 24px)); max-block-size: calc(100dvh - 76px); inset: 64px auto auto 50% !important; transform: translateX(-50%) !important; }
.bar-menu[data-menu='Stages']::backdrop { background: var(--color-scrim); }
.bar-menu[data-menu='Reader'] { inline-size: min(400px, calc(100vw - 24px)); }
.bar-menu .menu-heading { padding: 12px 8px 4px; color: var(--color-subtext1); font: var(--text-small)/var(--leading-small) var(--font-sans); }
.bar-menu > :first-child > .menu-heading:first-child, .bar-menu > .menu-heading:first-child { padding-block-start: 0; }
.bar-menu .menu-row { display: flex; align-items: center; inline-size: 100%; min-block-size: 28px; padding-inline: 8px; border-radius: 4px; text-align: start; text-decoration: none; color: var(--color-subtext1); }
.bar-menu .menu-row[aria-current] { background: var(--color-surface0); color: var(--color-text); }
@media (hover: hover) and (pointer: fine) {
  .menu-trigger:hover { color: var(--color-text); background: var(--color-surface0); }
  .bar-menu :is(a,button).menu-row:hover { background: var(--color-surface0); color: var(--color-text); }
}
.bar-menu .menu-row[aria-current] .menu-label { font-weight: 600; }
.bar-menu[data-menu='Stages'] section:not(.finished-group, .pending-group) .menu-label, .bar-menu[data-menu='Contents']:has([href='#overview\:progress-row']) .menu-label { color: var(--color-text); }
.bar-menu .menu-hint[data-state='waiting'], .bar-menu .menu-hint[data-state='in-progress'] { color: var(--color-subtext1); }
.bar-menu .menu-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar-menu .menu-hint { flex: none; display: inline-flex; align-items: center; gap: 6px; margin-inline-start: auto; padding-inline-start: var(--indent); font-size: var(--text-small); color: var(--color-subtext0); }
.bar-menu .menu-number { flex: none; inline-size: 28px; color: var(--color-subtext0); font-size: var(--text-small); }
</style>
