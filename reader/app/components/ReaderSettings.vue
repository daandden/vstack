<script setup lang="ts">
import { Button } from '@ui-sdk/vue/button';
import { Switch } from '@ui-sdk/vue/switch';
import { singleKeys } from '~/composables/navigation';
import type { Flow } from '~/utils/flow';
const { flow } = defineProps<{ flow?: Flow }>();
const colorMode = useColorMode();
const themes = ['System', 'Light', 'Dark'];
const keys = [['j k', 'Next and previous entry'], ['h l', 'Previous and next view'], ['n', 'Next thing that needs you'], ['m', 'Stages'], ['g', 'Contents'], ['Esc', 'Close a menu or a figure']];
const last = computed(() => flow?.lifecycle.at(-1));
function setKeys(enabled: boolean) {
  singleKeys.value = enabled;
  try { localStorage.setItem('flow-reader:single-keys', String(enabled)); } catch {}
}
</script>

<template>
  <h2 class="menu-heading">Theme</h2>
  <div role="group" aria-label="Color theme" class="themes"><Button v-for="theme in themes" :key="theme" :aria-pressed="colorMode.preference === theme.toLowerCase()" @click="colorMode.preference = theme.toLowerCase()">{{ theme }}</Button></div>
  <template v-if="flow">
    <h2 class="menu-heading">Keys</h2>
    <p v-for="[key, label] in keys" :key="key" class="menu-row"><span class="menu-number">{{ key }}</span>{{ label }}</p>
    <Switch class="menu-row" aria-label="Single-key shortcuts" :checked="singleKeys" @checked-change="setKeys"><span class="text-flow-text">Single-key shortcuts</span><small class="menu-hint">{{ singleKeys ? 'on' : 'off' }}</small></Switch>
    <h2 class="menu-heading">About</h2>
    <p class="menu-row">Revision {{ flow.revision }}<small v-if="last" class="menu-hint">{{ last.event === 'closed' && last.stopped ? 'stopped' : last.event }} {{ formatTime(last.time) }}</small></p>
    <p class="menu-row"><span class="menu-label">{{ flow.project }}<template v-if="flow.flow.crumb"> · {{ flow.flow.crumb }}</template></span></p>
  </template>
</template>

<style scoped>
.themes { display: flex; gap: 8px; padding-inline: 8px; }
.themes button { min-block-size: 28px; padding-inline: 12px; border-radius: 4px; color: var(--color-subtext1); }
.themes button[aria-pressed='true'] { box-shadow: inset 0 0 0 1px var(--color-surface1); color: var(--color-text); }
</style>
