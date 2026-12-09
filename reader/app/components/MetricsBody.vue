<script setup lang="ts">
import type { MetricsView, ValueView } from "#flow/model.ts";

const props = defineProps<{ m: MetricsView }>();
const hasBaseline = computed(() => props.m.baseline !== undefined);
const facts = computed(() => [["Workload", props.m.workload], ...(props.m.environment ? [["Environment", props.m.environment]] : []), ["Outcome", props.m.outcome]] as [string, string][]);
const unitNames: Readonly<Record<string, string>> = { ms: "milliseconds", s: "seconds", min: "minutes", h: "hours", "%": "percent" };
function addsUnit({ name, unit }: MetricsView["measurements"][number]) {
  const label = unitNames[unit] ?? unit;
  return ![unit, label].some(text => name.endsWith(`, ${text}`) || name.endsWith(` (${text})`));
}
const uncertainty = (v: ValueView) => {
  const u = v.uncertainty;
  if (!u) return '<span class="font-semibold text-flow-dimmed">not reported</span>';
  return "low" in u ? `${u.low} to ${u.high} <span class="text-small text-flow-subtext">(${inline(u.of)})</span>` : `±${u.plusminus} <span class="text-small text-flow-subtext">(${inline(u.of)})</span>`;
};
const change = (v: ValueView, unit: string) => {
  if (v.baseline) return '<span class="text-small text-flow-subtext">baseline</span>';
  if (v.delta_unavailable) return '<span class="font-semibold text-flow-dimmed">Outside numeric range</span>';
  if (v.delta === undefined) return '<span class="font-semibold text-flow-dimmed">No baseline value</span>';
  const relative = v.relative === undefined ? undefined : Math.abs(v.relative) >= 1
    ? Math.sign(v.relative) * Math.round(Math.abs(v.relative))
    : Number(v.relative.toFixed(1));
  return `${signed(v.delta)}${unit === "%" ? " pp" : ""}${relative !== undefined ? ` <span class="text-small text-flow-subtext">(${signed(relative)}%)</span>` : ""}`;
};
</script>

<template>
  <div class="grid gap-2">
    <dl class="grid grid-cols-[minmax(5rem,6rem)_1fr] items-baseline gap-x-4 gap-y-1 [&_dt]:text-small [&_dt]:font-semibold [&_dt]:text-flow-toned [&_dd]:ms-0"><template v-for="[k, v] in facts" :key="k"><dt>{{ k }}</dt><dd v-html="inline(v)" /></template></dl>
    <section v-for="me in m.measurements" :id="me.anchor" :key="me.anchor" class="grid gap-2" :aria-labelledby="`${me.anchor}-title`">
      <h3 :id="`${me.anchor}-title`" class="flex flex-wrap items-baseline gap-2">
        <span v-html="inline(me.name)" /> <span v-if="addsUnit(me)" class="text-small text-flow-subtext">({{ me.unit }})</span>
        <span v-if="me.better" class="text-small text-flow-subtext">{{ me.better === "lower" ? "Lower is better" : "Higher is better" }}</span>
        <span v-if="me.verdict" class="meta" :data-state="me.verdict === 'better' ? 'finished' : me.verdict === 'worse' ? 'failed' : 'unknown'"><span class="state-dot" aria-hidden="true" />{{ MEASURE_LABELS[me.verdict] }}</span>
      </h3>
      <MetricsChart v-if="typeof me.chart === 'string'" :measurement="me" />
      <dl v-if="me.chart && typeof me.chart === 'object'" class="grid grid-cols-[minmax(6rem,10rem)_minmax(0,1fr)] items-center gap-x-2 gap-y-1" aria-hidden="true">
        <template v-for="v in me.values" :key="v.anchor"><template v-if="v.value !== undefined">
          <dt>{{ v.label }}{{ v.baseline ? ' (baseline)' : '' }}</dt>
          <dd class="flex items-center gap-2 text-small text-flow-subtext">
            <span class="scalar-bar" :class="{ 'scalar-baseline': v.baseline }" :style="{ '--scalar-fraction': v.value / me.chart.max }" />
            <span>{{ v.value }} {{ me.unit }}</span>
          </dd>
        </template></template>
      </dl>
      <div class="relative overflow-x-auto">
        <table class="metrics-table w-full border-collapse tabular-nums [&_th]:text-small [&_th]:font-semibold [&_th]:text-flow-subtext [&_th]:pe-2 [&_th]:py-1 [&_thead_th]:border-be [&_thead_th]:border-flow-line [&_th]:text-start [&_th]:align-top [&_td]:pe-2 [&_td]:py-1 [&_td]:text-start [&_td]:align-top [&_tr:target]:bg-flow-accented">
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
                  <template v-if="v.value !== undefined">{{ v.value }}</template>
                  <span v-else class="text-small text-flow-subtext">No scalar reported</span>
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
  flex: none;
  inline-size: calc(clamp(0px, 100% - 8ch, 18.75rem) * var(--scalar-fraction));
  block-size: var(--spacing-2);
  border-radius: var(--radius-xs);
  background: var(--color-blue);
}

.scalar-baseline { background: var(--color-surface1); }

.metrics-table { min-inline-size: 38rem; table-layout: fixed; overflow-wrap: anywhere; }
.metrics-table thead th:nth-child(1) { inline-size: 27.55%; }
.metrics-table thead th:nth-child(2), .metrics-table thead th:nth-child(3) { inline-size: 12.25%; }
.metrics-table thead th:nth-child(4):not(:last-child) { inline-size: 22.45%; }
</style>
