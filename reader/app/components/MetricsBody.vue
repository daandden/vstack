<script setup lang="ts">
import type { MetricsView, ValueView } from "#flow/model.ts";

const props = defineProps<{ m: MetricsView }>();
const hasBaseline = computed(() => props.m.baseline !== undefined);
const facts = computed(() => [["Workload", props.m.workload], ...(props.m.environment ? [["Environment", props.m.environment]] : []), ["Outcome", props.m.outcome]] as [string, string][]);
const changeUnit = (unit: string) => (unit === "%" ? "pp" : unit);
const uncertainty = (v: ValueView) => {
  const u = v.uncertainty;
  if (!u) return '<span class="font-semibold text-flow-dimmed">not reported</span>';
  return "low" in u ? `${u.low} to ${u.high} <span class="text-small text-flow-subtext">(${inline(u.of)})</span>` : `±${u.plusminus} <span class="text-small text-flow-subtext">(${inline(u.of)})</span>`;
};
const change = (v: ValueView, unit: string) => {
  if (v.baseline) return '<span class="text-small text-flow-subtext">baseline</span>';
  if (v.delta_unavailable) return '<span class="font-semibold text-flow-dimmed">Outside numeric range</span>';
  if (v.delta === undefined) return '<span class="font-semibold text-flow-dimmed">No baseline value</span>';
  return `${signed(v.delta)} ${inline(changeUnit(unit))}${v.relative !== undefined ? ` <span class="text-small text-flow-subtext">(${signed(Number(v.relative.toFixed(1)))}%)</span>` : ""}`;
};
</script>

<template>
  <div class="grid gap-2">
    <dl class="grid grid-cols-[minmax(5rem,6rem)_1fr] items-baseline gap-x-4 gap-y-1 [&_dt]:text-small [&_dt]:font-semibold [&_dt]:text-flow-toned [&_dd]:ms-0"><template v-for="[k, v] in facts" :key="k"><dt>{{ k }}</dt><dd v-html="inline(v)" /></template></dl>
    <section v-for="me in m.measurements" :id="me.anchor" :key="me.anchor" class="grid gap-2" :aria-labelledby="`${me.anchor}-title`">
      <h3 :id="`${me.anchor}-title`" class="flex flex-wrap items-baseline gap-2">
        <span v-html="inline(me.name)" /> <span class="text-small text-flow-subtext">({{ me.unit }})</span>
        <span v-if="me.better" class="text-small text-flow-subtext">{{ me.better === "lower" ? "Lower is better" : "Higher is better" }}</span>
        <span v-if="me.verdict" class="meta" :data-state="me.verdict === 'better' ? 'finished' : me.verdict === 'worse' ? 'failed' : 'unknown'"><span class="state-dot" aria-hidden="true" />{{ MEASURE_LABELS[me.verdict] }}</span>
      </h3>
      <MetricsChart v-if="typeof me.chart === 'string'" :measurement="me" />
      <dl v-if="me.chart && typeof me.chart === 'object'" class="grid grid-cols-[minmax(6rem,10rem)_minmax(0,19rem)] items-center gap-x-2 gap-y-1" aria-hidden="true">
        <template v-for="v in me.values" :key="v.anchor"><template v-if="v.value !== undefined">
          <dt>{{ v.label }}{{ v.baseline ? ' (baseline)' : '' }}</dt>
          <dd class="flex items-center gap-2 text-small text-flow-subtext"><progress class="scalar-bar" :class="{ 'scalar-baseline': v.baseline }" :value="v.value" :max="me.chart.max" />{{ v.value }} {{ me.unit }}</dd>
        </template></template>
      </dl>
      <div class="relative overflow-x-auto">
        <table class="w-full border-collapse tabular-nums [&_th]:text-small [&_th]:font-semibold [&_th]:text-flow-subtext [&_th]:px-2 [&_th]:py-1 [&_thead_th]:border-be [&_thead_th]:border-flow-line [&_th]:text-start [&_th]:align-top [&_td]:px-2 [&_td]:py-1 [&_td]:text-start [&_td]:align-top [&_td]:whitespace-nowrap [&_tr:target]:bg-flow-accented">
          <thead>
            <tr><th scope="col">Series</th><th scope="col">Value</th><th scope="col">Samples</th><th scope="col">Uncertainty</th><th v-if="hasBaseline" scope="col">Change from baseline</th></tr>
          </thead>
          <tbody>
            <tr v-for="v in me.values" :id="v.anchor" :key="v.anchor" :data-missing="v.missing ? '' : undefined">
              <th scope="row" class="whitespace-nowrap text-body! font-normal! text-flow-text!"><span v-html="inline(v.label)" /><span v-if="v.baseline" class="text-small text-flow-subtext"> (baseline)</span></th>
              <template v-if="v.missing">
                <td class="value"><span class="font-semibold text-flow-dimmed">missing</span><span v-if="!hasBaseline && v.missing.reason" class="ms-1 text-small text-flow-subtext" v-html="inline(v.missing.reason)" /></td>
                <td /><td /><td v-if="hasBaseline" class="text-flow-subtext" v-html="inline(v.missing.reason ?? 'not reported')" />
              </template>
              <template v-else>
                <td class="value">
                  <span v-if="v.value !== undefined" class="inline-flex items-center gap-2">
                    <span class="min-w-[7ch] text-end">{{ v.value }} {{ me.unit }}</span>
                  </span><span v-else class="text-small text-flow-subtext">No scalar reported</span>
                </td>
                <td><template v-if="v.samples !== undefined">{{ Array.isArray(v.samples) ? v.samples.length : v.samples }}</template><span v-else class="font-semibold text-flow-dimmed">not reported</span></td>
                <td v-html="uncertainty(v)" />
                <td v-if="hasBaseline" v-html="change(v, me.unit)" />
              </template>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.scalar-bar {
  appearance: none;
  flex: 1;
  min-inline-size: 0;
  block-size: 0.5rem;
  overflow: hidden;
  border: 0;
  border-radius: 0.25rem;
  background: transparent;
  accent-color: var(--color-blue);
}

.scalar-bar::-webkit-progress-bar {
  background: transparent;
}

.scalar-bar::-webkit-progress-value {
  border-radius: inherit;
  background: var(--bar-color, var(--color-blue));
}

.scalar-bar::-moz-progress-bar {
  border-radius: inherit;
  background: var(--bar-color, var(--color-blue));
}
.scalar-baseline { --bar-color: var(--color-surface1); }
</style>
