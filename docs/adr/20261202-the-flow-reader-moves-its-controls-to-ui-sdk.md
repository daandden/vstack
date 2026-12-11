# The Flow reader moves its controls to UI SDK

The user asked for this when he started the `flow-page-ui-rewrite-8e03a6` grill on 2026-11-30 and confirmed the scope in Grill with docs Q1. It ends the reader's Reka exception in [ADR 20261126-web-fullstack-recommends-ui-sdk-and-the-reader-keeps-reka-for-now](20261126-web-fullstack-recommends-ui-sdk-and-the-reader-keeps-reka-for-now.md). These are accepted design decisions, not a claim that the implementation is complete.

The rewrite replaces the reader's copied reka-ui controls with `@ui-sdk/vue`, pinned to one exact version while UI SDK is in beta. The reader styles them from their `data-slot` and state attributes with its own tokens and does not import `web.css`. Each screen gets the agent bridge and its agent test, as the ui-sdk Utility requires.

## Considered Options

- **Wait until UI SDK leaves beta**, as chosen on 2026-11-26. The rewrite touches every control anyway, and a later move would redo that work.

## Consequences

- `reka-ui` leaves the reader's dependencies.
