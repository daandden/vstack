# Comparison and Metrics fields, version 1

Read this reference before publishing a `comparison` or `metrics` Result. Use the common Result and revision fields in [Result fields](results.md).

Use `catalog` to list shapes and `describe comparison --compact` or `describe metrics --compact` for current field contracts. The rules below cover relationships, measurements, and reader behavior.

For a measurement, state the outcome in the Result `title`. For example, write "The check now takes two minutes" instead of "Speed test". Name the test in `workload`. Explain the result in `outcome`. Give the limits in `environment`, such as the machine, input size, and run count. Report an inconclusive result as such.

  - `comparison` puts alternatives side by side. It has `alternatives`, two or more `{ ref, name }` with an optional `summary` and `attachments` (that side's own evidence); `criteria`, one or more `{ ref, name }` with an optional `description`; `assessments`, at most one `{ alternative, criterion, finding }` per pair, with optional `evidence` (such as the file and line). And `verdict`, the verdict you recorded: `{ outcome, reason }`, where `outcome` is `chosen` with `alternative` naming the choice, or `tie` or `inconclusive` with no `alternative`. A pair with no assessment shows as not assessed.
    - To score a comparison, give the Result one positive `max_score`. Give each assessed pair a numeric `score` between zero and that maximum. Explain the score in `finding`. Omit a score you do not know. The reader totals only complete scores. It groups criteria that earned the same score for every alternative and counts them in each total. The verdict alone names the winner.
    - Put how you compared the alternatives in `method` and what the comparison cannot prove in `limits`. Both are optional. Use a short `label` such as "Plans compared". Link to the original plans in the explanation.
  - `metrics` carries measurements. It has `workload` (what was measured, such as the operation and its inputs), an optional `environment`, `outcome` (the outcome as you report it), `series` (each `{ ref, label }`, such as a commit or a variant, with `baseline: true` on at most one), and `measurements`. Each measurement has `ref`, `name`, `unit`, optional `better` (`lower` or `higher`), an optional reported `verdict` (`better`, `worse`, `no-difference`, or `inconclusive`), and `values`. Without `chart`, a value is `{ series, value }`, where `value` is a JSON number, with optional `samples` (the run count) and `uncertainty` (`{ low, high, of }` or `{ plusminus, of }`, where `of` names it, such as `min to max` or `95% CI`), or `{ series, missing }` with the reason there is none. A series with no value shows as missing, never as zero. The reader draws scalar bars for measurements without `chart` and shows each reported scalar value's computed change from the baseline. It rates nothing, so a verdict appears only when you give one. [Metrics charts](#metrics-charts) defines point and sample data and optional scalar values.
    - Each measurement's bars share a scale from zero. A measurement with a negative value keeps its numeric table and has no bars.
    - Deltas use the measurement's unit. A `%` measurement uses `pp` for its absolute delta. A zero baseline has no relative percentage. A delta outside the numeric range shows as unavailable.

## Metrics charts

When this Result or attachment supports a Flow question:

Before writing or revising a Flow question, follow the ten plain-question rules and round checklist in `skill://flow-page/references/reader-needs.md`.


For named or dated bars, give a measurement `bars` instead of `values` and `chart`. Omit `series` when all measurements use bars. Use the same object without `ref` in a Topic note's `charts` list.

```json
{
	"ref": "duration",
	"name": "Minutes for one full check.",
	"unit": "minutes",
	"better": "lower",
	"note": "Shorter is better. Blue: after the change.",
	"bars": [
		{ "label": "Before", "value": 23.1 },
		{ "label": "After", "value": 1.9, "marked": true }
	]
}
```

Use distinct `label` strings or distinct `date` strings in `YYYY-MM-DD` form throughout one chart. Give each bar a nonnegative number or a `missing` reason instead of `value`. Set `marked` to `true` on the bars to notice. Explain the marks in words in `note`.

For any chart, put the unit in its `name`. Use the optional `note` to explain what to look for and, if you set `better`, which direction is better. To state a conclusion before a chart, give it a `finding` with a `title` and optional `detail`. For line and scatter charts, give the horizontal unit in `x_unit` when known.

For series data, set `chart` to `line`, `scatter`, or `histogram`. Scalar `values` without `chart` keep their numeric tables and zero-based bars.

- `line` and `scatter` require each measured series value to carry `points`, a non-empty array of `{ x, y }` pairs of finite JSON numbers. Lines connect points in increasing x order. Scatter draws dots without connections.
- `histogram` requires `samples`, a non-empty array of finite JSON numbers, instead of a sample count. The reader bins the samples on a shared scale across series. The data table retains every raw sample, including duplicates.
- A charted series value may omit its scalar `value`, or report it alongside the chart data. The reader never derives a scalar or a verdict from points or samples. Without scalar values on both sides, there is no scalar baseline delta.
- Point charts still accept an integer `samples` count. Scalar measurements still use `samples` as a positive integer count. Raw sample arrays require `chart: "histogram"`.
- `unit`, `better`, `verdict`, the baseline series, and reported `uncertainty` retain their meanings. Uncertainty describes the reported measurement, not per-point error bars. Explicit `{ series, missing }` values remain available for runs that produced no data.
- These chart kinds apply only to Metrics measurements. A question's `data-chart` Visual kind still uses captured Mermaid source under [Reader needs and Visual kinds](reader-needs.md); linking a Metrics Result does not satisfy that question-local need.

For example, a line measurement can omit both scalar values:

```json
{
	"ref": "latency",
	"name": "Latency by concurrency",
	"unit": "ms",
	"better": "lower",
	"chart": "line",
	"values": [
		{ "series": "main", "points": [{ "x": 1, "y": 10 }, { "x": 8, "y": 24 }] },
		{ "series": "branch", "points": [{ "x": 1, "y": 8 }, { "x": 8, "y": 16 }] }
	]
}
```

The reader marks baseline series in the legend and uses dashed baseline lines or outlined baseline marks. Each chart has an exact-value data table and keyboard navigation. Tab focuses the chart; arrow keys move through points; Home and End reach the first and last points. Focused values are announced and shown below the chart. Theme colors update without a reload.
