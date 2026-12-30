import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { editStoredFlow } from '../../../../tests/support/flow-store.ts';

const task = 'UI SDK and OpenPencil';
const goal = 'agents build web pages with UI SDK and hand over designs from OpenPencil.';
const status = { kind: 'status', verdict: 'Do not merge yet.', sentence: 'Two of seven problems are being fixed, five are next.' };
const axes = ['standards', 'spec', 'blast-radius'].map(axis => ({ axis, status: 'findings' }));
const suggestions = [
	['Say which approvals the final check may ask for', 'An approval could interrupt the final check.', 'Name the checks before starting.'],
	['Clean up even when saving the evidence fails', 'A failed write can leave a copy on disk.', 'Clean up on failure too.'],
	['Use one example for each tool', 'The examples could be confused.', 'Name the tool in each example.'],
	['Note the version in the receipt', 'A reader cannot identify the source version.', 'Save the version with the receipt.'],
	['Label the file before uploading it', 'Two copies have the same name.', 'Use the agreed name.'],
	['Make the warning easier to find', 'A reader can miss the warning.', 'Put it before the command.'],
	['Keep a link to the previous design', 'An older design is hard to compare.', 'Link the earlier design.'],
	['Check the folder first', 'A missing folder interrupts the upload.', 'Check it before copying.'],
].map(([title, impact, action]) => ({ title, impact, action, label: 'Suggestion', axis: 'standards', blocking: false, location: 'open-pencil/SKILL.md', evidence: 'The review checked open-pencil/SKILL.md.' }));
const required = [
	{
		title: 'A design upload can send a file you never agreed to',
		impact: 'If the design changes between your yes and the upload, PikPak gets the new file under the name of the agreed one.',
		evidence: 'A test did exactly that, and both downloads were wrong. [Test output](https://example.org/upload)',
		action: 'copy the agreed file first, check the copy, and upload only that copy.',
		location: 'open-pencil/references/create-design-baseline.md',
		diff: '@@ -1 +1,2 @@\n-pikpak upload "$saved_fig" -p "$folder_id" -n "$sha256.fig"\n+# upload_fig is a private copy, checked against the agreed fingerprint\n+pikpak upload "$upload_fig" -p "$folder_id" -n "$sha256.fig"',
	},
	{
		title: 'Typing /skill:open-pencil leaves no record on this page',
		impact: 'You could agree on a design in chat, and later find nothing about it here.',
		action: 'a design you agree on in chat gets its own stage on this page, unless a stage is already open.',
		location: 'open-pencil/SKILL.md', evidence: 'open-pencil/SKILL.md',
		diff: '@@ -8 +8,3 @@\n The live document can change independently.\n+For standalone work, follow flow-page’s “Stage entry/exit line” first.\n+When another workflow reads this skill, stay in that workflow’s stage.',
	},
	...[
		['Your yes to a design also uploads it, and nothing tells you', 'Approval also transfers a file.', 'Explain where the file goes.'],
		['On plain HTML pages agents cannot use the controls', 'The agent cannot open a row.', 'Connect the agent bridge.'],
		['The test without your login still used it, so it proves little', 'A missing login could still fail.', 'Run with an isolated home.'],
		['Setting up a new app may fail, because nobody tried it', 'A new app may lack dependencies.', 'Try a fresh app.'],
		['A test can show the names of your other open designs', 'The capture may include another project.', 'Use an isolated canvas.'],
	].map(([title, impact, action]) => ({ title, impact, action, location: 'open-pencil/SKILL.md', evidence: 'The check ran against the old instructions.' })),
].map((entry, index) => ({ ...entry, label: 'Finding', blocking: true, repair: index < 2 ? 'being-fixed' : 'not-started', axis: axes[index % 3]!.axis }));
const proofs = {
	title: 'Three other risky parts passed their own tests',
	summary: 'Each of them could have damaged your work. Uploads are not one of them. Their problems are listed above.',
	entries: [
		{ tested: 'A merge saves your edits and leaves out ignored files', outcome: 'passed', detail: 'Before vstack merges a ticket, a helper command lists every file the agent changed. The old command stopped with an error when one of them was a file Git ignores. The new one lists all edited, new and deleted files, and it leaves the files you prepared for your own next commit alone.', failure: 'If this were wrong, a merge could miss some work.', evidence: '[Test output](https://example.org/merge)' },
		{ tested: 'The UI SDK copy is the exact public version, with its licence', outcome: 'passed', failure: 'The copy could lack the licence.' },
		{ tested: 'omp finds both new skills without warnings', outcome: 'passed', failure: 'The skills could be unavailable.' },
	],
};
const first = {
	kind: 'result', shape: 'review', ref: 'review', title: 'Design uploads are not safe yet', axes,
	summary: 'If this were merged now, PikPak could keep a design you never approved, and the build would use it.',
	entries: [...required, ...suggestions], proofs,
};
const followUp = {
	kind: 'result', shape: 'review', ref: 'review', title: 'All optional suggestions are done, except one test', axes,
	entries: [
		{ title: 'Will agents always find the right one of the two skills?', impact: 'UI SDK and OpenPencil describe themselves in similar words. Testing which one an agent picks costs paid sessions, so the agent did not run it.', evidence: 'Pull request #631 names the gap.', location: 'Pull request #631', action: 'If you want the test, say so in chat.', repair: 'not-tested' },
		{ title: 'UI SDK could have changed without you choosing it', impact: 'vstack copies skills from other projects and notes a fixed version for each one. The old rule named four projects, and UI SDK was not on that list. For example, the next update could have copied a newer UI SDK with changed controls.', action: 'The new rule covers every project. [GLOSSARY.md](https://github.com/daandden/vstack/blob/main/GLOSSARY.md)', evidence: 'GLOSSARY.md', location: 'GLOSSARY.md' },
		{ title: 'Two skills explained the same Nuxt setup', impact: 'One of them would have gone out of date without anyone noticing.', action: 'Now one skill explains it and the other links there.', location: 'ui-sdk/SKILL.md', evidence: 'ui-sdk/SKILL.md', diff: '@@ -1 +1 @@\n-In a Nuxt 4 or newer app using @ui-sdk/vue, add "@ui-sdk/vue" to modules in nuxt.config.ts.\n+For Vue or Nuxt, follow web-fullstack’s UI SDK package setup.' },
		...suggestions.slice(0, 5),
	].map((entry, i) => ({ repair: 'fixed', ...entry, axis: axes[i % 3]!.axis, blocking: false, label: 'Suggestion' })),
};
const cleanup = {
	kind: 'result', shape: 'code', ref: 'review', label: 'Cleanup', title: 'One comment shortened, one removed',
	summary: 'They repeated what the code below them already says. Nothing behaves differently.',
	entries: [
		{ file: 'decision-register.yaml', diff: '@@ -4,3 +4,3 @@\n # Row fields: id, upstream, kind, path and tree\n-# held_path. originals: lists vstack-only artifacts. utility: lists Utility skills.\n+# held_path.\n # scripts/check-register.ts checks this file; see README.md.' },
		{ file: 'blast-radius/scripts/pr-clone.ts', diff: '@@ -1,4 +1 @@\n-// Moves an omp Isolated clone to a PR\'s head commit and checks the untracked inputs.\n-// `prepare` detaches the clone at the head.\n-// `check` only verifies.\n import { existsSync, readFileSync } from "node:fs";' },
	],
};

function screen(result: typeof first | typeof followUp | typeof cleanup, rows: string[]): ScreenFixture {
	return f => {
		let flow = f.open(task, result === followUp ? 'implement' : 'code-review', goal);
		if (result === followUp) {
			f.send(flow, status, first);
			f.finish(flow);
			flow = f.stage(flow, 'code-review');
		}
		const { review } = f.send(flow, result === followUp ? { kind: 'status', verdict: 'All seven required fixes are done.', sentence: 'One optional test was skipped.' } : status, result);
		if (result === followUp) f.finish(flow);
		editStoredFlow(f.home, flow.flow, state => {
			state.results.at(-1)!.captured = result === followUp ? '2026-11-26T16:41:00Z' : '2026-11-26T15:50:00Z';
		});
		return {
			url: `${flow.live.url}#${review}`,
			async act(page) {
				for (const name of rows) await page.getByRole('button', { name }).click();
				if (rows.length) await page.getByRole('heading', { name: result.title, exact: true }).click();
				await page.keyboard.press('Home');
			},
			async check(page) {
				await page.getByRole('heading', { name: result.title, exact: true }).waitFor();
				for (const name of rows) await page.getByRole('button', { name, expanded: true }).waitFor();
				await page.waitForFunction(() => window.scrollY === 0);
			},
		};
	};
}

const review = screen(first, ['A design upload can send', 'Typing /skill:open-pencil', 'A merge saves your edits']);
export const reviewFixtures = {
	45: review, 46: review, 47: review, 61: screen(cleanup, []),
	67: screen(followUp, ['Will agents always find', 'UI SDK could have changed', 'Two skills explained']),
};
