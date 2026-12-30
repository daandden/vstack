<script setup lang="ts">
import { Button } from "@ui-sdk/vue/button";
import { singleKeys } from "~/composables/navigation";

const colorMode = useColorMode();
const themes = ["System", "Light", "Dark"];
const keys = [
  [["n"], "next thing that needs you"], [["j", "k"], "next and previous entry"], [["h", "l"], "previous and next stage"],
  [["m"], "stages"], [["g"], "contents"], [["Esc"], "close"],
] as const;
function toggleKeys() {
  singleKeys.value = !singleKeys.value;
  try { localStorage.setItem("flow-reader:single-keys", String(singleKeys.value)); } catch {}
}
</script>

<template>
  <div class="menu-heading">Theme</div>
  <div role="group" aria-label="Color theme" class="themes">
    <Button v-for="theme in themes" :key="theme" class="menu-button" :aria-pressed="colorMode.preference === theme.toLowerCase()" @click="colorMode.preference = theme.toLowerCase()">{{ theme }}</Button>
  </div>
  <div class="menu-heading">Keys</div>
  <div class="keys">
    <p v-for="[names, label] in keys" :key="label"><template v-for="name in names" :key="name"><kbd>{{ name }}</kbd>{{ " " }}</template>{{ label }}</p>
  </div>
  <div class="menu-heading" aria-live="polite">Single keys are {{ singleKeys ? "on" : "off" }}</div>
  <p class="switch-keys"><Button class="menu-button" :aria-label="`Turn ${singleKeys ? 'off' : 'on'} single keys`" @click="toggleKeys">Turn {{ singleKeys ? "off" : "on" }}</Button></p>
</template>

<style scoped>
.themes { display: flex; gap: var(--spacing-2); margin-block: var(--spacing-2); }
.keys { display: grid; gap: 6px; margin-block: var(--spacing-2); }
.menu-button { padding: 3px 10px; border-radius: var(--radius-sm); font-size: var(--text-small); line-height: var(--leading-body); color: var(--color-text); background: var(--color-surface0); cursor: pointer; }
.menu-button[aria-pressed="true"] { box-shadow: 0 0 0 1px var(--color-blue); }
.switch-keys { margin-block-start: 6px; }
@media (hover: hover) and (pointer: fine) {
  .menu-button:hover { background: var(--color-surface1); }
}
</style>
