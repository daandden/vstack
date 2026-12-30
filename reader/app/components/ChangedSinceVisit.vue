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

const SHOWN = 5;
const changes = computed(() => flow.value && previous.value && !storageUnavailable.value ? changesSinceVisit(flow.value, previous.value) : []);
const visitCount = useState<number>("overview-visit-count", () => 0);
watchEffect(() => { visitCount.value = changes.value.length; });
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
  <section v-if="storageUnavailable || changes.length" id="overview:visit-row" class="reader-card" data-stop aria-label="New since you last looked">
    <div class="section-label">New since you last looked</div>
    <p v-if="storageUnavailable" class="quiet">This browser does not keep your last visit, so the page cannot compare.</p>
    <VisitChangeRow v-for="change in changes.slice(0, SHOWN)" :key="change.id" :change="change" />
    <ReviewRow v-if="changes.length > SHOWN" id="overview:more-changes-toggle" :label="`Show ${changes.length - SHOWN} more`">
      <div v-if="readerFolds.has('overview:more-changes-toggle-row')">
        <VisitChangeRow v-for="change in changes.slice(SHOWN)" :key="change.id" :change="change" />
      </div>
    </ReviewRow>
  </section>
</template>
