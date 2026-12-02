---
name: in-your-own-words
description: Restate your intent and clarify your request with expert terms from checked sources without starting the task.
disable-model-invocation: true
---

# Prepare the request

## Restate the intent

Read the user's own words and the files they supplied. Restate in your own words the user's stated goals and the problem they want to solve. Label your interpretation and any unresolved intent separately from stated requirements.

If `interrogate` calls for an intent-only check, return only this restatement to the caller. Stop before vocabulary research or rewriting. The caller owns review and any questions about unresolved intent.

## Find the words that change the request

If the evidence fits more than one problem, list two or three candidates. Give each the term that names it and the observation that would distinguish it. Explain which candidate you use for the vocabulary and why. Keep that choice distinct from what the user stated.

Give 8 to 12 expert terms ranked by how much each would change what gets built. For each term, give its plain meaning, the part of the request it names, a linked example from a real project, paper, or system, and what the term lets the user ask an agent to do. Open each link and check that the source uses the term in the stated sense. Cut any citation you cannot confirm. Do not pad the list.

Choose two or three neighboring fields that solved the same kind of problem under different names. For each, explain what carries over, where the analogy breaks, and which terms are useful here. Call out relevant concerns the request leaves out.

## Rewrite the description

Use the checked terms to rewrite the user's description. Clarify what the user asked for without adding goals or requirements. Keep concerns the user did not raise separate from the rewrite.

Stop at request preparation. Do not execute the task or treat the rewrite as approved.

## Return the result

Follow `skill://flow-page`'s "Stage entry/exit line". Publish the restatement, vocabulary, and rewritten description as distinct sections of a Document Result. In a Flow, summarize the Result in chat without a separate report page. When not enrolled, put the full result in chat.

Derived from pstack's `in-your-own-words` and `reframe`. See the [MIT notice](LICENSE).
