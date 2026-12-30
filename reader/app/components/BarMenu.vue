<script setup lang="ts">
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/vue/popover";
import { focusBeforeMenu, nextReadingIndex, openMenu, singleKeys, shortcutEligible } from "~/composables/navigation";

const { name, icon, hotkey, narrow } = defineProps<{ name: NonNullable<typeof openMenu.value>; icon: string; hotkey?: string; narrow?: boolean }>();
const page = import.meta.client ? document.body : undefined;

function toggle(open: boolean) {
  if (open) {
    focusBeforeMenu.value = undefined;
    openMenu.value = name;
  } else if (openMenu.value === name) openMenu.value = undefined;
}
function firstRow() {
  const panel = document.querySelector(`[data-menu='${name}']`);
  return panel?.querySelector<HTMLElement>("[aria-current]") ?? panel?.querySelector<HTMLElement>("a[href], button");
}
function move(e: KeyboardEvent) {
  if (!shortcutEligible(e)) return;
  const by = (singleKeys.value && e.key === "j") || e.key === "ArrowDown" ? 1 : (singleKeys.value && e.key === "k") || e.key === "ArrowUp" ? -1 : 0;
  if (!by) return;
  const rows = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(".menu-link, .planned a, button")];
  const at = rows.findIndex(row => row === document.activeElement || row.parentElement?.matches(".menu-row:focus-within"));
  const target = rows[nextReadingIndex(at, rows.length, by)];
  if (target) { e.preventDefault(); target.focus({ preventScroll: true }); target.scrollIntoView({ block: "nearest" }); }
}
</script>

<template>
  <Popover :open="openMenu === name" :modal="!!hotkey" @open-change="toggle">
    <PopoverTrigger :id="`flow-${name.toLowerCase()}`" class="menu-trigger" :aria-label="name" :title="hotkey ? `${name} (${hotkey})` : name" :aria-keyshortcuts="singleKeys ? hotkey : undefined">
      <span :class="icon" aria-hidden="true" />
    </PopoverTrigger>
    <PopoverContent class="bar-menu" :class="{ narrow }" :data-menu="name" :aria-label="name" :container="page" :initial-focus="firstRow" :final-focus="() => focusBeforeMenu" @keydown="move">
      <div class="menu-body"><slot /></div>
      <p v-if="hotkey" class="menu-keys"><kbd>{{ singleKeys ? "j" : "↑" }}</kbd>{{ " " }}<kbd>{{ singleKeys ? "k" : "↓" }}</kbd> move · <kbd>Enter</kbd> open · <kbd>Esc</kbd> close</p>
    </PopoverContent>
  </Popover>
</template>

<style>
.menu-trigger { flex: none; display: grid; place-items: center; inline-size: 24px; block-size: 24px; border-radius: var(--radius-sm); color: var(--color-subtext0); cursor: pointer; }
.menu-trigger span { inline-size: 16px; block-size: 16px; }
@media (hover: hover) and (pointer: fine) {
  .menu-trigger:hover { color: var(--color-text); background: var(--color-surface0); }
}
.bar-menu {
  box-sizing: border-box;
  position: fixed;
  inset: calc(var(--bar) + var(--spacing-2)) var(--spacing-gutter) auto auto !important;
  transform: none !important;
  display: flex;
  flex-direction: column;
  inline-size: min(736px, 100vw - 2 * var(--spacing-gutter));
  max-block-size: calc(100dvh - var(--bar) - 2 * var(--spacing-2));
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--color-surface1);
  border-radius: var(--radius-lg);
  box-shadow: 0 12px 32px rgb(0 0 0 / 35%);
  background: var(--color-mantle);
  color: var(--color-text);
}
.bar-menu[data-menu="Stages"] { inline-size: min(832px, 100vw - 2 * var(--spacing-gutter)); }
.bar-menu.narrow { inline-size: min(430px, 100vw - 2 * var(--spacing-gutter)); }
.bar-menu[data-menu="Reader"] { inline-size: min(340px, 100vw - 2 * var(--spacing-gutter)); }
.bar-menu:not([data-menu="Reader"])::backdrop { inset-block-start: var(--bar); background: var(--color-base); opacity: 0.72; }
.menu-body {
  min-block-size: 0;
  max-block-size: 800px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding-block: 0 8%;
  animation: menu-fade linear;
  animation-timeline: scroll(self);
}
/* The timeline runs only while the list overflows, so a short list has no mask. */
@keyframes menu-fade {
  from, 99% { mask-image: linear-gradient(#000 92%, transparent); }
}
.menu-heading { margin-block: var(--spacing-2) 2px; color: var(--color-subtext0); font: var(--text-small)/var(--leading-small) var(--font-sans); }
.menu-keys { flex: none; margin-block-start: 6px; color: var(--color-subtext0); font-size: var(--text-small); line-height: var(--leading-small); }
.bar-menu kbd { padding-inline: 5px; border: 0; border-radius: var(--radius-xs); color: inherit; background: var(--color-surface0); font-size: var(--text-small); line-height: 18px; }
@media (width <= 560px) {
  .bar-menu { inset-inline-end: var(--spacing-2) !important; inline-size: calc(100vw - 2 * var(--spacing-2)); }
  .bar-menu[data-menu="Stages"] { inline-size: calc(100vw - 2 * var(--spacing-2)); }
}
</style>
