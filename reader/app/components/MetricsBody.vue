<script setup lang="ts">
import type { MetricsView, ValueView } from "#flow/model.ts";
import { measurementsFor } from "~/utils/measurements";

const props = defineProps<{ m: MetricsView; anchor: string }>();
const page = computed(() => measurementsFor(props.m));
const hasBaseline = computed(() => props.m.baseline !== undefined);
const unitNames: Readonly<Record<string, string>> = { ms: "milliseconds", s: "seconds", min: "minutes", h: "hours", "%": "percent" };
function addsUnit({ name, unit }: MetricsView["measurements"][number]) {
  const label = unitNames[unit] ?? unit;
  return ![unit, label].some(text => name.endsWith(`, ${text}`) || name.endsWith(` (${text})`));
}
const uncertainty = (v: ValueView) => {
  const u = v.uncertainty;
  if (!u) return '<span class="font-semibold text-flow-dimmed">not reported</span>';
  return "low" in u ? `${u.low} to ${u.high} (${inline(u.of)})` : `±${u.plusminus} (${inline(u.of)})`;
};
const change = (v: ValueView, unit: string) => {
  if (v.baseline) return "baseline";
  if (v.delta_unavailable) return '<span class="font-semibold text-flow-dimmed">Outside numeric range</span>';
  if (v.delta === undefined) return '<span class="font-semibold text-flow-dimmed">No baseline value</span>';
  const relative = v.relative === undefined ? undefined : Math.abs(v.relative) >= 1
    ? Math.sign(v.relative) * Math.round(Math.abs(v.relative))
    : Number(v.relative.toFixed(1));
  return `${signed(v.delta)}${unit === "%" ? " pp" : ""}${relative !== undefined ? ` (${signed(relative)}%)` : ""}`;
};
</script>

<template>
  <div class="measurements">
    <p v-html="inline(m.outcome)" />
    <template v-for="me in page.measurements" :key="me.anchor">
      <p v-if="me.finding"><strong>{{ me.finding.title }}</strong> {{ me.finding.detail }}</p>
      <template v-if="me.figure">
        <MeasureFigure :id="me.anchor" :figure="me.figure" />
        <p v-if="me.report" class="quiet">{{ me.report }}</p>
      </template>
      <section v-else :id="me.anchor" class="grid gap-1" :aria-labelledby="`${me.anchor}-title`">
      <h3 :id="`${me.anchor}-title`" class="measure-title flex flex-wrap items-baseline gap-2">
        <span v-html="inline(me.name)" /> <span v-if="addsUnit(me)" class="text-small text-flow-subtext">({{ me.unit }})</span>
        <span v-if="me.direction" class="text-small text-flow-subtext">{{ me.direction }}</span>
        <span v-if="me.verdict" class="meta" :data-state="me.verdict === 'better' ? 'finished' : me.verdict === 'worse' ? 'failed' : 'unknown'"><span class="state-dot" aria-hidden="true" />{{ MEASURE_LABELS[me.verdict] }}</span>
      </h3>
      <p v-if="me.note" class="quiet" v-html="inline(me.note)" />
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
      <div class="relative overflow-x-auto mbs-2">
        <table class="metrics-table w-full border-collapse tabular-nums [&_th]:text-small [&_th]:text-flow-subtext [&_th]:pe-2 [&_th]:py-1 [&_thead_th]:border-be [&_thead_th]:border-flow-line [&_thead_th]:font-normal [&_thead_th]:leading-[var(--leading-small)] [&_th]:text-start [&_th]:align-top [&_td]:pe-2 [&_td]:py-1 [&_td]:text-start [&_td]:align-top [&_tr:target]:bg-flow-accented">
          <thead>
            <tr><th scope="col">Series</th><th scope="col">Value ({{ me.unit }})</th><th scope="col">Samples</th><th scope="col">Uncertainty ({{ me.unit }})</th><th v-if="hasBaseline" scope="col">Change from baseline ({{ me.unit === '%' ? 'pp' : me.unit }})</th></tr>
          </thead>
          <tbody>
            <tr v-for="v in me.values" :id="v.anchor" :key="v.anchor" :data-missing="v.missing ? '' : undefined">
              <th scope="row" class="whitespace-nowrap text-body! font-normal! text-flow-text!"><span v-html="inline(v.label)" />{{ v.baseline ? ' (baseline)' : '' }}</th>
              <template v-if="v.missing">
                <td class="value">missing<template v-if="!hasBaseline && v.missing.reason">{{ " " }}<span v-html="inline(v.missing.reason)" /></template></td>
                <td /><td /><td v-if="hasBaseline" v-html="inline(v.missing.reason ?? 'not reported')" />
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
    </template>
    <ExactNumbers :id="`${anchor}-numbers`" :tables="page.tables" />
    <p v-if="m.environment" class="limits" v-html="inline(m.environment)" />
  </div>
</template>

<style scoped>
.measurements { display: grid; gap: 10px; }
.measurements strong { font-weight: var(--font-weight-semibold); }
.limits { font-size: var(--text-small); line-height: var(--leading-small); color: var(--color-subtext0); }
.measure-title { font: inherit; font-weight: var(--font-weight-semibold); }
.measure-title > :is(.text-small, .meta) { font-weight: normal; line-height: var(--leading-small); }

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
