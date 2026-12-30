<script setup lang="ts">
import { Scale } from '@unovis/ts/types/scale';
import { useElementSize } from '@vueuse/core';
import { extent } from 'd3-array';
import { nextChartPoint, type MeasureFigure } from '~/utils/measurements';

const { figure } = defineProps<{ figure: MeasureFigure }>();
const { width } = useElementSize(useTemplateRef('plot'));
const day = 86_400_000;
const dateLabel = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const numberLabel = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 });
const anchor = (i: number, length: number) => i === 0 ? 'start' : i === length - 1 ? 'end' : 'middle';

function dateTicks(start: number, end: number, narrow: boolean) {
  if (start === end) return [start];
  const count = Math.round((end - start) / day);
  const step = Math.ceil(count / (narrow ? 3 : 6) / 7) * 7;
  const ticks = [start];
  for (let n = step; n < count / 2; n += step) ticks.push(start + day * n);
  if (!narrow) {
    for (let n = Math.floor(count / 2 / step) * step; n > 0; n -= step) {
      const tick = end - day * n;
      if (tick - ticks.at(-1)! >= day * step / 2) ticks.push(tick);
    }
    const boundary = new Date(end);
    boundary.setUTCDate(0);
    const t = boundary.getTime();
    if (start < t && t < end && [...ticks, end].every(v => Math.abs(t - v) >= day * step / 2)) ticks.push(t);
  }
  return [...ticks, end].sort((a, b) => a - b);
}

const drawing = computed(() => {
  const right = width.value - 8;
  if (right <= 64) return;
  const dates = figure.kind === 'bars';
  const [min, max] = dates ? [0, figure.max] : extent(figure.points, p => p.y);
  const y = Scale.scaleLinear().domain([Math.min(0, min!), Math.max(0, max!) || (min ? 0 : 1)]).nice(3).range([150, 20]);
  const ticks = y.ticks(3).map(value => ({ y: Math.round(y(value)), text: numberLabel.format(value) }));
  if (!dates) {
    const [low, high] = extent(figure.points, p => p.x);
    const x = Scale.scaleLinear().domain([Math.min(0, low!), Math.max(0, high!) || (low ? 0 : 1)]).nice(4).range([34, right - 22]);
    const labels = x.ticks(4).map(value => ({ x: x(value), text: numberLabel.format(value) }));
    labels.at(-1)!.x += 16;
    const dots = figure.points.map(p => ({ x: Math.round(x(p.x)), y: Math.round(y(p.y)), text: `${p.x} ${figure.xUnit}, ${p.y} ${figure.unit}` }));
    return { ticks, labels, dots };
  }
  const start = Date.parse(figure.rows[0]!.label), end = Date.parse(figure.rows.at(-1)!.label);
  const step = (right - 4 - 34) / (1 + (end - start) / day);
  const x = (date: number) => 34.5 + ((date - start) / day + 0.5) * step;
  const labels = dateTicks(start, end, width.value <= 480).map((date, i) => ({
    x: !i ? 36 : date === end ? right - 5 : Math.round(x(date)), text: dateLabel.format(date),
  }));
  const bars = figure.rows.flatMap(row => row.value === undefined ? [] : [{
    x: x(Date.parse(row.label)), y: y(row.value), width: Math.max(1, step - 3), marked: row.marked,
    text: `${row.label}: ${row.description}`, value: row.value,
  }]);
  const peak = bars.find(bar => bar.value === figure.max && bar.value > 0);
  return { ticks, labels, bars, peak };
});

const index = shallowRef(-1);
const marks = computed(() => drawing.value?.bars ?? drawing.value?.dots ?? []);
const current = computed(() => marks.value[index.value]);
function move(event: KeyboardEvent) {
  const next = nextChartPoint(event.key, index.value, marks.value.length);
  if (next === undefined) return;
  event.preventDefault();
  index.value = next;
}
</script>

<template>
  <div ref="plot" class="plot">
    <svg v-if="drawing" role="img" :aria-label="figure.caption" :tabindex="marks.length ? 0 : undefined"
      aria-description="Use the arrow keys to inspect values. Home and End show the first and last values."
      @focus="index = 0" @blur="index = -1" @keydown="move">
      <template v-for="tick in drawing.ticks" :key="tick.y">
        <line x1="34" :x2="width - 8" :y1="tick.y" :y2="tick.y" stroke="var(--color-surface1)" />
        <text x="26" :y="tick.y + 4" text-anchor="end">{{ tick.text }}</text>
      </template>
      <circle v-for="(dot, i) in drawing.dots" :key="i" :cx="dot.x" :cy="dot.y" r="3" fill-opacity="0.7"><title>{{ dot.text }}</title></circle>
      <rect v-for="bar in drawing.bars" :key="bar.text" :x="bar.x - bar.width / 2" :width="bar.width" :y="bar.y" :height="150 - bar.y" :rx="bar.marked ? 0 : 1.5" :fill="bar.marked ? 'var(--color-blue)' : 'var(--color-subtext0)'"><title>{{ bar.text }}</title></rect>
      <text v-if="drawing.peak" :x="drawing.peak.x" :y="drawing.peak.y - 6" text-anchor="middle" fill="var(--color-text)">{{ drawing.peak.value }}</text>
      <text v-for="(label, i) in drawing.labels" :key="label.x" :x="label.x" y="172" :text-anchor="anchor(i, drawing.labels.length)">{{ label.text }}</text>
      <circle v-if="current" :cx="current.x" :cy="current.y" r="5" fill="none" stroke="var(--color-text)" stroke-width="2" />
    </svg>
    <p v-if="current" role="status">{{ current.text }}</p>
  </div>
</template>

<style scoped>
.plot, .plot svg { inline-size: 100%; block-size: 178px; }
.plot { position: relative; }
.plot p { position: absolute; inset-block-start: 0; inset-inline-start: 0; padding-inline: var(--spacing-1); font-size: var(--text-small); background: var(--color-mantle); }
.plot svg { font-size: var(--text-small); fill: var(--color-subtext0); }
</style>
