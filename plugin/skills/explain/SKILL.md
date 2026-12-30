---
name: explain
description: Explain existing code, a change, or a subsystem in conversation, combining how it works with evidence for why it exists. Use when the user asks how code works.
---

# Explain

Explain what the thing is, how it works, and why it has that shape. The goal is understanding, not a code change or course workspace.

## Step 1. Orient

Read the conversation to learn why the person asks and what they already know. Skip familiar material and put depth where their question is. Read just enough code to identify the target.
Use the caller's vstack root if supplied. Otherwise resolve the root per the Private-mode rule. Open the marked `explain` session folder through `skill://vstack-tmp` and keep Flow figure sources inside it, in a distinct run entry.

Check enrollment through `skill://flow-page`'s "Stage entry/exit line" before any Flow discovery or creation. An explanation outside a Flow stays in chat. Read-only investigators return findings to the coordinator.

## Step 2. Let how and why investigate

For a subsystem, run both. A small change can need just one.

Before this step, read skill://vstack-fan-out.

Fan-out (skill://vstack-fan-out): parts: one per skill (how, why). One `task` call; `tasks[]` has one item per part, each with `agent: "vstack-explorer"`. Each `task`: run `skill://how` or `skill://why` on the target and return its output unedited with citations, inference labels, and any figure points, the vstack root, the Scratch dir and session id. Wait for every result. If they cannot start, stop: report the explanation as not written, because it has no how or why findings.

Wait for both results before blending them. For a single selected skill, read and run it yourself.

## Step 3. Explain

Start with a plain definition and tie it to this code. Then explain the mechanism, deeper reasons, and edge cases. Use cited findings instead of repeating the investigation.
Give the smallest complete answer first. Describe what happens as the person uses the thing when that makes the flow clear. Function lists are reference, not an explanation.
Reword for clarity. Keep cited evidence, labeled inferences, and gaps distinct.

## Step 4. Keep it conversational

No quizzes, pacing labels, or requests to repeat the explanation. Stop at a natural break. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) to an optional depth choice. Deliver a remaining question through `ask` under `skill://flow-page`'s "Every ask in a Flow" when enrolled, or plain `ask` in chat. In a one-shot run, deliver the complete explanation without an interaction requirement.

## Step 5. Build the picture on one page

In a Flow, publish the explanation as a Document Result through `flow-page submit`. Use headed `sections` with prose, lists, code with source locations, and numbered citations. Keep citations and inference labels beside the claims. Follow-up ad-hoc answers in this Flow are Documents too, not separate report pages. Revise the same explanation with `revises` and a `change` when correcting or extending it during this run.

Write each figure's Mermaid in your own context. For three or more moving parts, draw a build-up series of two to four figures. The figures are successive versions of one diagram, not separate diagrams for separate phases. Write the first Mermaid source for the core path. For each later figure, copy the previous figure's Mermaid source. Keep its diagram type, nodes or participants, and connections. Add just one part. Before delivery, compare each pair of consecutive sources to check that the later figure preserves the earlier diagram and adds only one part.

In a Flow, draw figures through `skill://vstack-figures`. Write each source to this run's Scratch entry with a unique basename. Capture each source as a `mermaid` attachment and place `figure` blocks in reading order. The reader draws them with Pele. Keep an unavailable figure's reason visible instead of substituting a drawing.

In native chat, put each figure's Mermaid in a `mermaid` code block in the reply, in reading order. Do not use `skill://vstack-figures` or `render.ts`, and write no figure files.

In a Flow, publish the Document before returning. Never open the page automatically.

## Reply

Lead with the main point. In a Flow, summarize what it is, how it works, and why, with the complete explanation and evidence on the Flow page. Outside a Flow, give the complete explanation and evidence in chat.
