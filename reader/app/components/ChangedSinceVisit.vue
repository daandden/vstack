<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
import { changesSinceVisit, type Visit } from "~/utils/flow";
import { onReaderReload, readReloadState, savedState } from "~/composables/reload";
import { readerFolds } from "~/composables/navigation";
const { flow } = useReaderState();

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

const changes = computed(() => flow.value && previous.value && !storageUnavailable.value
  ? changesSinceVisit(flow.value, previous.value) : { entries: [], marked: new Set<string>() });
const visibleChanges = computed(() => changes.value.entries);
const visitCount = useState<number | null>("overview-visit-count");
watchEffect(() => { visitCount.value = storageUnavailable.value || !previous.value || visibleChanges.value.length ? visibleChanges.value.length : null; });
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
  <OverviewNeedsYou v-if="flow?.waiting.count" :flow="flow" :marked="changes.marked" />
  <nav v-if="storageUnavailable || !previous || visibleChanges.length" id="overview:visit-row" data-stop aria-label="Changed since you last looked">
    <h2 class="overview-label">Changed since you last looked<span v-if="visibleChanges.length"> · {{ visibleChanges.length }}</span></h2>
    <p v-if="storageUnavailable" class="quiet">Browser-local viewing state is unavailable. This visit cannot be remembered.</p>
    <p v-else-if="!previous" class="quiet">First visit in this browser. This revision is remembered locally for your next visit.</p>
    <template v-else>
      <ul class="list-none">
        <li v-for="b in visibleChanges.slice(0, 3)" :key="b.id">
          <ReaderLink :href="`#${b.destination}`" class="change-row"><span class="truncate">{{ b.label }}</span><small>{{ b.status.toLowerCase() }}<template v-if="b.historical"> · Historical</template> →</small></ReaderLink>
        </li>
      </ul>
      <ReaderFold v-if="visibleChanges.length > 3" id="overview:more-changes" :label="`${visibleChanges.length - 3} more`">
        <template v-if="readerFolds.has('overview:more-changes')">
          <ReaderLink v-for="b in visibleChanges.slice(3)" :key="b.id" :href="`#${b.destination}`" class="change-row"><span class="truncate">{{ b.label }}</span><small>{{ b.status.toLowerCase() }} →</small></ReaderLink>
        </template>
      </ReaderFold>
    </template>
  </nav>
</template>

<style scoped>
.change-row { display: flex; justify-content: space-between; align-items: center; gap: var(--indent); min-block-size: var(--spacing-control); padding-inline-start: var(--indent); color: var(--color-subtext1); }
.change-row small { flex: none; font-size: var(--text-small); }
</style>
