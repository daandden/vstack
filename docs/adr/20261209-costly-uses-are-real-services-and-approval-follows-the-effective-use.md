# Costly uses are real services, and approval follows the effective use

> [ADR 20261212-implementation-checks-follow-omp-and-costly-approval-covers-the-use](20261212-implementation-checks-follow-omp-and-costly-approval-covers-the-use.md) replaces start-count approval for implement and implement-spec. The first approval covers the same effective use through delivery, subject to explicit limits.

The user chose this in the `reduce-verifier-friction-79fe6c` grill. A Costly use is one that reaches a real service beyond localhost, needs a real credential or account, or spends paid quota. Command duration no longer makes a use Costly, so a long suite needs no approval. This amends [ADR 0062](0062-the-agent-picks-test-seams-and-asks-only-for-costly-ones.md) and supersedes the duration cutoff in [ADR 20261130-final-verification-starts-automatically-with-a-five-minute-local-approval-cutoff](20261130-final-verification-starts-automatically-with-a-five-minute-local-approval-cutoff.md). Final verification still starts without a launch question.

An approval covers the effective use for the delivery: the operation, service, account or credential route, resource, quota, and number of starts. It applies across attempts. A corrected command with the same effective use keeps its approval. A new account or credential route, wider scope, or an exhausted start allowance still asks. Every start is still claimed before it runs. The frozen per-attempt dispatch plan and its tokens are removed. In the sessions, a misspelled planned command and one more needed start stopped runs and reopened approval questions that waited from 2 minutes to 19 hours.

## Considered Options

- Granting one extra recovery start with each approval. The user kept starts exactly as approved.
