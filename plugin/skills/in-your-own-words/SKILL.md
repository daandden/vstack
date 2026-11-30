---
name: in-your-own-words
description: Restate your intent, find the expert terms for your problem, and propose a deeper prompt without starting the task.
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

## Propose one deeper prompt

Name the professional practices the request omits, the raw sources a practitioner would use instead of digests, the specific methods and tools, and the evidence someone besides you or the user could check. Use those details and the checked terms to rewrite the prompt. Keep its original scope.

Have the proposed prompt call for a prototype or experiment for each choice that evidence can settle. Have it request a recommendation based on the observations. Leave product and preference decisions to the user. Return the proposed rewrite separately from the restatement. Stop at prompt preparation. Do not execute the task or treat the rewrite as approved.

## Return the result

Follow `skill://flow-page`'s "Stage entry/exit line". Publish the restatement, vocabulary, and proposed rewrite as distinct sections of a Document Result. In a Flow, summarize the Result in chat without a separate report page. When not enrolled, put the full result in chat.

Derived from pstack's `in-your-own-words`, `reframe`, and `sharpen`. See the [MIT notice](LICENSE).
