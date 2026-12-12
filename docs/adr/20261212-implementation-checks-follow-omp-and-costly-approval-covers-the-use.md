# Implementation checks follow omp and Costly approval covers the use

Four omp sessions stopped after focused checks passed because vstack required a full suite that omp prohibited. In the `omp-implementation-verification-c71cf5` grill, the maintainer chose sufficient checks before review and one approval per external use, without asking the user to allocate starts. These decisions apply to implement and implement-spec through delivery.

## Author checks

Stage 1 Q1 amends the full-suite requirement in [ADR 20261209-the-author-suite-gates-review-and-one-staged-verifier-drives-each-attempt](20261209-the-author-suite-gates-review-and-one-staged-verifier-drives-each-attempt.md). The coordinator accepts the smallest checks omp permits that cover the integrated change. Record what passed, why it suffices and the tree it covers. Use a full suite only when necessary and permitted. Moving an unconditional suite to another agent would leave the conflict intact.

Review, repair and shipping use the same rule. Unrelated regressions can surface later. Required CI and [independent proof on the committed change](0043-an-independent-verifier-owns-final-proof-at-every-end-state.md) remain separate requirements.

## External use

Stage 1 Q2 amends the start-count requirement in [ADR 20261209-costly-uses-are-real-services-and-approval-follows-the-effective-use](20261209-costly-uses-are-real-services-and-approval-follows-the-effective-use.md). Ask before the first Costly use. Approval covers the same effective use throughout that delivery, including permitted repairs. Record starts without asking the user to allocate them. The user can spend more on a repair than on the first attempt. A changed use, an explicit limit or a provider confirmation still governs execution. Never widen an earlier limited approval.

Check prerequisites before spending and diagnose failures before repeating work. Approval grants no extra retries. Keep the [own-run recovery limit](0070-agents-recover-their-own-run-failures-with-one-retry.md) and the separate Verifier repair limit.
