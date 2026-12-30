<script setup lang="ts">
import { current, openDocument, stageCards, tab } from "~/composables/navigation";
import type { Flow } from "~/utils/flow";
import { contentsMenu } from "~/utils/menus";

const { flow } = defineProps<{ flow: Flow }>();
const { pickers } = useReaderState();
const changed = useState<number>("overview-visit-count", () => 0);
const groups = computed(() => contentsMenu(flow, tab.value, pickers.value, changed.value, openDocument.value));
const at = computed(() => {
  const ids = groups.value.flatMap(group => group.rows.map(row => row.id));
  const id = current.value;
  if (id && ids.includes(id)) return id;
  const target = id && document.getElementById(id);
  const entry = target && ids.find(row => document.getElementById(row)?.contains(target));
  if (entry) return entry;
  // The header of a fold stands for the first entry inside it.
  const fold = target && target.closest("[data-slot='collapsible']");
  return (fold && ids.find(row => fold.contains(document.getElementById(row))))
    || stageCards.get(tab.value) || flow.stageEntries.get(tab.value)?.openEntry?.id || ids[0];
});
</script>

<template>
  <MenuGroups :groups="groups" :current="at" kind="location" />
  <p v-if="!groups.length" class="quiet">Nothing to jump to here.</p>
</template>
