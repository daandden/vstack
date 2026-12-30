# The Flow page arranges recorded facts in one page model

The user chose this in the `flow-page-doop-draft-c5e436` grill on 2026-12-30, in Grill with docs Stage 5 Q1 and Q2. These are accepted design decisions, not a claim that the implementation is complete.

The approved Flow page shows facts that no agent records today, such as the repair state of a review finding. It also shows which question the picker has on screen. Agents record the missing facts as typed fields. The Flow store keeps facts, consent, order, and corrections. One page model in the reader turns that content into the status line, rows, menus, and sections that every view draws. The page model leaves out a fact that was never recorded.

The Local Flow host serves the live state beside the content: Picker presence, observations, and connection. Picker presence now names the question on screen and carries a sequence number. The omp-tools Ask card reports each move. The page follows a move and never reads one as an answer. The plain omp form reports no moves, so the page shows only the number of questions in the round.

## Considered options

- **The host builds finished screens** (Q1, option B). It adds a second format that must change together with the page. The reader already arranges the content on the server and in the browser, and still needs local reading state.
- **Agents write the layout of each question.** Questions would look different from each other, and no check could hold the approved shape.
- **One picker for each question** (Q2, option B). It works with every omp form. The user would wait for the agent between questions and could not change an earlier pick.

## Consequences

- The Ask card in `daandden/tern-plugins` changes with this work. An older card leaves the page on the first question of a round.
- A quiz is answered in the picker. The page then writes nothing to the Flow. Stored quiz attempts stay readable.
