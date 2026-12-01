# A checked ask call owns the Flow panel

This amends [ADR 0056](0056-flow-questions-show-their-link-in-a-flow-panel.md) for ordinary `ask` based on the `flow-panel-misses-pickers-66aa89` grill and implementation review. A checked ordinary `ask` owns the Flow panel and Picker presence while the tool runs, whether stock omp or the omp-tools Ask card draws the form. The panel has no header or tag: its only content is the clickable Flow URL, or the error that replaces it when the link is unavailable.

## Eval and Ratchet

Eval's `tool.ask` has no execution start and end events. A veto after the guard can also skip `tool_result`. For Eval only, start the panel once the checked picker opens and clear it on settlement. Wrap stock `formDialog` on the shared UI owner. Honor the Ask card's existing optional dialog callback for the same Eval call ([#629](https://github.com/daandden/vstack/issues/629)). Ratchet still uses a shared-owner `askDialog` wrapper for its Stage link. If omp offers no `askDialog` to wrap, warn once per session without changing the approval path.

## Considered options

- Use dialog wrappers and the Ask card callback for ordinary asks too. Rejected because both omp's UI object layout and the picker implementation can change independently of the `ask` tool.
- Use only tool events for Eval. Rejected because a later veto can leave a stale panel that hides the next question in the same Eval.

## Consequences

- For native `ask`, a queued dialog, such as a parallel tool approval, can be on screen while the panel already shows. With pictures attached, the panel stays a few seconds after submit while native `ask` describes them.
