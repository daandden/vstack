# Comparison and Metrics fields, version 1

Read this reference before publishing a `comparison` or `metrics` Result. Use the common Result and revision fields in [Result fields](results.md).

Use `catalog` to list shapes and `describe comparison --compact` or `describe metrics --compact` for current field contracts. The rules below cover relationships, measurements, and reader behavior.

  - `comparison` puts alternatives side by side. It has `alternatives`, two or more `{ ref, name }` with an optional `summary` and `attachments` (that side's own evidence); `criteria`, one or more `{ ref, name }` with an optional `description`; `assessments`, at most one `{ alternative, criterion, finding }` per pair, with optional `evidence` (such as the file and line). And `verdict`, the verdict you recorded: `{ outcome, reason }`, where `outcome` is `chosen` with `alternative` naming the choice, or `tie` or `inconclusive` with no `alternative`. A pair with no assessment shows as not assessed.
  - `metrics` carries measurements. It has `workload` (what was measured, such as the operation and its inputs), an optional `environment`, `outcome` (the outcome as you report it), `series` (each `{ ref, label }`, such as a commit or a variant, with `baseline: true` on at most one), and `measurements`. Each measurement has `ref`, `name`, `unit`, optional `better` (`lower` or `higher`), an optional reported `verdict` (`better`, `worse`, `no-difference`, or `inconclusive`), and `values`. Without `chart`, a value is `{ series, value }`, where `value` is a JSON number, with optional `samples` (the run count) and `uncertainty` (`{ low, high, of }` or `{ plusminus, of }`, where `of` names it, such as `min to max` or `95% CI`), or `{ series, missing }` with the reason there is none. A series with no value shows as missing, never as zero. The reader draws scalar bars for measurements without `chart` and shows each reported scalar value's computed change from the baseline. It rates nothing, so a verdict appears only when you give one. [Metrics charts](#metrics-charts) defines point and sample data and optional scalar values.
    - Each measurement's bars share a scale from zero. A measurement with a negative value keeps its numeric table and has no bars.
    - Deltas use the measurement's unit. A `%` measurement uses `pp` for its absolute delta. A zero baseline has no relative percentage. A delta outside the numeric range shows as unavailable.

## Metrics charts

When this Result or attachment supports a Flow question:

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger: true` for a choice that takes real work to reverse. Use `clears` for the open or resolved blocker its answer clears. Write what the blocker waits for and how to clear it. A Result figure about a decision shows what was chosen.


A measurement may set `chart` to `line`, `scatter`, or `histogram`. Measurements without `chart` keep their numeric tables and zero-based bars.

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
