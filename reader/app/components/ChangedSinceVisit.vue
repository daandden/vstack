<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
const { flow } = useReaderState();
import { changesSinceVisit, type Visit } from "~/utils/flow";
import { onReaderReload, readReloadState, savedState } from "~/composables/reload";

const previous = shallowRef<Visit>();
const storageUnavailable = shallowRef(false);
let key: string | undefined;

function readVisit(value: string | null, revision: number): Visit | undefined {
  if (!value) return;
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return; }
  const saved = savedState(parsed, { revision: "number", blocks: "record" });
  if (!saved || !Number.isSafeInteger(saved.revision) || saved.revision < 0 || saved.revision > revision) return;
  const blocks: Record<string, string> = {};
  for (const [id, token] of Object.entries(saved.blocks)) {
    if (typeof token !== "string") return;
    blocks[id] = token;
  }
  return { revision: saved.revision, blocks };
}

const changes = computed(() => flow.value && previous.value ? changesSinceVisit(flow.value, previous.value) : []);
onReaderReload("visit", () => previous.value ?? null);

onMounted(() => {
  watch(flow, f => {
    if (!f) return;
    const nextKey = `flow-visit:${location.pathname}:${f.flow.id}`;
    try {
      if (nextKey !== key) {
        key = nextKey;
        const restored = readReloadState("visit");
        previous.value = readVisit(restored === undefined ? localStorage.getItem(key) : JSON.stringify(restored), f.revision);
      }
      localStorage.setItem(key, JSON.stringify({ revision: f.revision, blocks: f.visit.blocks } satisfies Visit));
      storageUnavailable.value = false;
    } catch {
      storageUnavailable.value = true;
    }
  }, { immediate: true, flush: "post" });
});
</script>

<template>
  <nav class="grid gap-1.5 text-small" aria-labelledby="visit-changes-title">
    <h3 id="visit-changes-title" class="sr-only">Changed since your last visit</h3>
    <p v-if="storageUnavailable" class="quiet">Browser-local viewing state is unavailable. This visit cannot be remembered.</p>
    <p v-else-if="!previous" class="quiet">First visit in this browser. This revision is remembered locally for your next visit.</p>
    <template v-else>
      <p class="quiet">Since revision {{ previous.revision }}. Viewing state stays in this browser and never answers a question.</p>
      <ul v-if="changes.length" class="grid gap-1.5 list-disc ps-5 marker:text-flow-dimmed">
        <li v-for="b in changes" :key="b.id">
          <a :href="`#${b.destination}`" class="[overflow-wrap:anywhere]">{{ b.label }} <span class="text-flow-subtext">{{ b.status }} · {{ b.stageLabel }}<template v-if="b.historical"> · Historical, retained order</template></span></a>
        </li>
      </ul>
      <p v-else class="quiet">No new or revised blocks since your last visit.</p>
    </template>
  </nav>
</template>
