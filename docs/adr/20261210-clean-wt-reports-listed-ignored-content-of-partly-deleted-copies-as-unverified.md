---
status: accepted
---

# clean-wt reports listed ignored content of partly deleted copies as unverified

A partly deleted task copy is a legacy omp task folder whose single mount lost its `.git`. clean-wt has no Git index or status for it, so it compares the remaining files with a source repository that the investigator proposes. Issue #725 asked what happens to paths on the disposable list of [clean-wt skips byte proof for listed generated ignored content](20261124-clean-wt-skips-byte-proof-for-listed-generated-ignored-content.md) inside such a copy. The maintainer chose to report them as unverified ignored content, not to skip them silently. The inventory lists each group with its file count and size, and the copy is dirty while any group remains. Removal then goes through the approval question, which names the ignored content that would be deleted without byte proof.

The earlier decision still holds for every checkout that has Git state. This decision is a narrow exception to it.

## Considered Options

- Treat listed paths as disposable, as for other checkouts. Rejected: these copies are old and no Git status says what the task changed. A hand edit inside `node_modules` would be deleted with no question.

## Consequences

A partly deleted copy that holds only listed ignored content still needs approval before removal. The approval question and the investigator's verdict name that content.
