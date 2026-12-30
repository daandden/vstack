import type { BarChart, MetricsView } from '#flow/model.ts';
import { askLabel, type Flow } from './flow';
import { MEASURE_LABELS } from './format';

type Measurement = MetricsView['measurements'][number];

function caption(chart: BarChart | Measurement) {
  const { name, unit, note } = chart;
  const words = ` ${name.toLowerCase().replace(/[(),.:]/g, ' ')} `;
  const missing = [unit, 'x_unit' in chart && chart.x_unit].filter(u => u && !words.includes(` ${u.toLowerCase()} `));
  const withUnits = missing.length ? `${name} (${missing.join(', ')})` : name;
  return note ? `${withUnits} ${note}` : withUnits;
}

function barsFor(chart: BarChart, better?: Measurement['better']) {
  const dated = chart.bars[0]!.date !== undefined;
  const bars = dated ? chart.bars.toSorted((a, b) => a.date!.localeCompare(b.date!)) : chart.bars;
  let max = 0, precision = 0;
  let best: number | undefined;
  for (const { value, marked } of bars) {
    if (value === undefined) continue;
    max = Math.max(max, value);
    if (!dated && marked && better && (best === undefined || (better === 'lower' ? value < best : value > best))) best = value;
    const text = String(value);
    if (!text.includes('e')) precision = Math.max(precision, text.split('.')[1]?.length ?? 0);
  }
  const rows = bars.map(bar => {
    const label = bar.date ?? bar.label;
    const value = bar.value !== undefined && !String(bar.value).includes('e') ? bar.value.toFixed(precision) : String(bar.value ?? '');
    const text = bar.missing ? `missing: ${bar.missing}` : `${value} ${chart.unit}`;
    const emphasize = bar.marked && best !== undefined && bar.value === best;
    return { ...bar, label, emphasize, valueText: value, description: bar.marked ? `${text}, marked` : text, fraction: (bar.value ?? 0) / (max || 1) };
  });
  return { kind: 'bars' as const, caption: caption(chart), unit: chart.unit, rows, dated, max, missing: dated ? rows.filter(row => row.missing) : [] };
}

function figureFor(me: Measurement) {
  if (me.bars) return barsFor({ ...me, bars: me.bars }, me.better);
  const single = me.values.length === 1 && me.values[0];
  if (me.chart === 'scatter' && me.x_unit && single && single.points && !single.baseline && single.value === undefined && !single.uncertainty && !single.samples) {
    return { kind: 'scatter' as const, caption: caption(me), measurement: me, points: single.points, unit: me.unit, xUnit: me.x_unit };
  }
}

export type MeasureFigure = NonNullable<ReturnType<typeof figureFor>>;
export function measurementsFor(metrics: MetricsView) {
  const measurements = metrics.measurements.map(me => {
    const figure = figureFor(me);
    const direction = me.better && (me.better === 'lower' ? 'Lower is better' : 'Higher is better');
    const report = figure && [!me.note && direction, me.verdict && MEASURE_LABELS[me.verdict]].filter(Boolean).join(' · ');
    return { ...me, figure, report, direction };
  });
  return { measurements, tables: measurements.filter(({ figure }) => figure && (figure.kind === 'scatter' || figure.dated)) };
}

export function topicPage(flow: Flow, topic: Flow['topics'][number], id: string) {
  const links = topic.questions.map((question, i) => {
    const stage = flow.question.get(question)?.stage;
    const other = topic.stage && stage && topic.stage !== stage ? flow.stage.get(stage)?.label : undefined;
    const label = askLabel(flow, question) + (other ? ` in ${other}` : '');
    const last = i === topic.questions.length - 1;
    return {
      id: question, label,
      before: !i ? "" : last ? " and " : ", ",
      text: last && topic.sourceTexts.length ? `${label},` : label,
    };
  });
  const charts = (topic.charts ?? []).map((chart, i) => ({
    anchor: `${id}-chart-${i + 1}`, finding: chart.finding, figure: barsFor(chart),
  }));
  const inlineBody = !topic.body.startsWith("- ") && !topic.body.includes("\n");
  return { links, inlineBody, charts, tables: charts.filter(chart => chart.figure.dated) };
}

export function nextChartPoint(key: string, current: number, count: number) {
  if (!count) return;
  switch (key) {
    case 'Home': return 0;
    case 'End': return count - 1;
    case 'ArrowLeft':
    case 'ArrowUp': return Math.max(0, current - 1);
    case 'ArrowRight':
    case 'ArrowDown': return Math.min(count - 1, current + 1);
  }
}
