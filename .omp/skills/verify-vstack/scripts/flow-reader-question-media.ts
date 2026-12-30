import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { history, pick, q, round, words } from './flow-reader-stage-cases.ts';

const crossing = (bridge: boolean) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 170 60" width="170" height="60" fill="none" stroke="currentColor" stroke-width="1.5">
<path d="M85 6V54"/><path d="M20 30${bridge ? 'H78a7 7 0 0 1 14 0' : ''}H150"/><path d="m144 26 6 4-6 4M81 48l4 6 4-6"/></svg>`;

const drawingQuestion = (state: 'waiting' | 'answered' | 'opened'): ScreenFixture => f => {
	const now = 'The change is built and tested on a branch. Nothing is live yet.';
	const flow = f.open('Improve the diagram drawer', 'implement', 'draw diagrams with fewer tokens and no loss in quality.', now);
	const title = 'The new drawing instructions make worse diagrams. Fix them, ship them, or stop?';
	const first = f.send(flow, round('The new instructions need a trial.', q('trial', 'How should we test the drawing instructions?'))).trial!;
	f.send(flow, words(first, 'draw figures with gpt 6.1 sol (high) and judge with Opus 5.5 (high)', { outcome: 'question', unresolved: 'Compare the drawings.' }));
	const caption = 'The likely reason the new drawings lost, not tested yet';
	const sample = (ref: string, description: string) => {
		const path = `${ref}.svg`;
		f.file(path, crossing(ref === 'original'));
		return { kind: 'attachment', type: 'svg', ref, caption, description, path, origin: 'Arrow crossing sample' };
	};
	const { drawing } = f.send(flow,
		sample('original', 'The agent reads the arrow rules. A bridge shows two separate arrows.'),
		sample('changed', 'The map skips the arrow rules. The arrows look joined.'),
		round(now, q('drawing', title, {
			again: first, brief: { again_note: 'with the test results you wanted', asked_again_because: 'done. Opus 5.5 compared 24 pairs of drawings and chose the better one each time.' },
			description: 'The change does two things to the instructions a drawing agent reads. It removes the limit on how many boxes a diagram may hold. It also adds a **reading map**: a list of which rule pages to read and which to skip.',
			example: 'Normal drawings now cost 28% fewer tokens, but they are worse. For example, crossing arrows lose the small bridge that shows they are separate. The likely cause is the map, but no test has tried the change without it.',
			needs: [{ kind: 'before-after', need: 'See where the bridge is missing.' }, { kind: 'comparison-table', need: 'Compare diagram quality and token savings.' }],
			figures: [{ kind: 'before-after', attachment: 'original', problem: 'after' }, { kind: 'before-after', attachment: 'changed' }],
			table: { columns: ['24 comparisons with today', 'New drawing won', 'Tokens saved against today'], rows: [
				{ cells: ['18 normal diagrams', '5 of 18', '28%'] }, { cells: ['6 hardest diagrams', '0 of 6', 'under 1%'] },
			] },
			options: [
				{ label: 'Test again without the reading map', does: 'Agents read all rule pages again. The box limit stays removed. Then the 24 comparisons run once more.', recommended: 'Best first step, because it shows whether the map is the cause.', gains: ['Shows whether removing the limit alone helps.', 'Keeps every other part of the change.'], costs: ['Gives up the saving from reading fewer pages. Nobody has measured how much of the 28% that is.', 'About 15 more minutes.'] },
				{ label: 'Add the skipped page to the map', does: 'The map keeps skipping other pages but includes the arrow rules. Then the 24 comparisons run once more.', gains: ['Still skips the other pages, so a part of the saving stays. The new run shows how much.'], costs: ['The cause is a guess, so it can lose again.', 'About 15 more minutes.'] },
				{ label: 'Ship it as it is', does: 'The new instructions go live for every diagram.', gains: ['Normal drawings cost 28% fewer tokens.'], costs: ['Diagrams get worse. The new drawing won only 5 of 24 comparisons.', 'The hardest drawings save less than 1%.'] },
				{ label: 'Stop here', does: 'The work stays on its branch, with these results. Diagrams stay as they are today.', gains: ['Nothing gets worse, and the work is kept.'], costs: ['The task stays open.'] },
			],
		})));
	if (state !== 'waiting') f.send(flow, pick(drawing!, 'B'), {
		kind: 'status', verdict: 'The agent puts the arrow rules back into the map and runs the 24 comparisons again.', sentence: 'It comes back with the result.',
	});
	return {
		url: `${flow.live.url}#${state === 'waiting' ? drawing : flow.stage}`,
		diagram: { agreed: '.canvas.dg', reader: '.sides' },
		async act(page) {
			await page.keyboard.press('Home');
			if (state === 'opened') await page.getByRole('button', { name: /^Q1 The new drawing instructions/ }).click();
		},
		async check(page) {
			if (state === 'waiting') await page.getByRole('heading', { name: title, exact: true }).waitFor();
			else await page.getByRole('button', { name: /Q1 .*You: Add the skipped page to the map/, expanded: state === 'opened' }).waitFor();
			if (state === 'answered') return;
			await page.getByRole('table').getByText('under 1%', { exact: true }).waitFor();
			await page.getByRole('img', { name: caption }).nth(1).waitFor();
			await page.waitForFunction(() => window.scrollY === 0);
		},
	};
};

export const waiting = drawingQuestion('waiting');

const pane: ScreenFixture = f => {
	const now = 'Nothing is built yet. A wrong restart can end work in one of your 14 open panes.';
	const flow = f.open('Update old omp panes', 'implement', 'move old omp panes to the newest omp without losing work.', now);
	const title = 'How should the update know that a pane is idle?';
	f.file('work.mmd', `flowchart LR
 a["The agent answers or asks you<br/>you see it working"] sign@-->|visible as| b["Tern’s “working” sign<br/>the update can check it"]
 c["A shell command runs<br/>the reply already ended"] process@-->|visible as| d["A process started by omp<br/>the update can check it"]
 e["A subagent runs<br/>the reply already ended"] hidden@-.->|visible as| f["Nothing<br/>a restart ends its work"]:::bad
 class sign,process ok
 class hidden bad`);
	f.file('report.mmd', 'flowchart LR\n a["A subagent runs<br/>inside omp"] report@-->|visible as| b["Busy report<br/>written by omp itself"]\n class report ok');
	const { idle } = f.send(flow,
		{ kind: 'attachment', ref: 'work', type: 'mermaid', path: 'work.mmd', caption: 'The first two kinds of work can be seen from outside.', description: 'A subagent works inside omp, so only omp itself can report it.', origin: 'Idle detection audit' },
		{ kind: 'attachment', ref: 'report', type: 'mermaid', path: 'report.mmd', caption: 'Busy report', origin: 'Proposed check' },
		round(now, q('idle', title, {
			description: 'To update a pane, the update skill restarts its omp. That ends whatever the pane is doing, so it may only restart idle panes.\n\nFrom outside, a pane can look finished while work still runs. For example, an agent writes “I started a reviewer” and stops, but the reviewer is a subagent and still reads your code. Today nothing outside omp can find it, so the update would restart the pane and end the review.',
			needs: [{ kind: 'context-diagram', need: 'See which activity is visible.' }, { kind: 'option-preview', need: 'See how a subagent would be reported.' }],
			figures: [{ kind: 'context-diagram', attachment: 'work' }],
			options: [
				{ label: 'Let omp-tools report when it is busy', does: 'omp-tools is your plugin that runs inside every omp. New panes then report whether they are busy. The 14 already open cannot, so they are checked from outside, once.', recommended: 'Best for you, because you often have subagents running.', gains: ['Every new pane is judged correctly, subagents included.'], costs: ['In the 14 old panes a subagent can still be missed, one time.', 'Adds a part to omp-tools that always runs, with its own tests.'], preview: { kind: 'option-preview', attachment: 'report' } },
				{ label: 'Only look from outside', does: 'The skill trusts Tern’s “working” sign and looks for child processes. Nothing is added to omp.', gains: ['Smallest change: one skill and its script.'], costs: ['It can miss a subagent in every pane, on every run, and end its work.'] },
				{ label: 'Do not build it now', does: 'The findings go to the issue, and you move old panes by hand.', gains: ['No running work is at risk.'], costs: ['The 14 old panes stay old until you move them.', 'You check every pane yourself before you restart it.'] },
			],
		})));
	return {
		url: `${flow.live.url}#${idle}`,
		diagram: { agreed: '.canvas.f3', reader: '.decision-visual' },
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('heading', { name: title }).waitFor();
			const drawing = page.viewportSize()!.width <= 560 ? 'ol' : 'svg';
			await page.getByRole('img').first().locator(drawing).first().waitFor();
			await page.getByRole('list', { name: 'Choices' }).getByRole('img').locator(drawing).waitFor();
			await page.waitForFunction(() => window.scrollY === 0);
		},
	};
};

function popup(task: string): ScreenFixture {
	return f => {
		const now = 'The build starts after this answer.';
		const flow = f.open(task, 'grill-with-docs', 'you always get the page link before a question.', now);
		const title = 'What should the popup before a question say?';
		const earlier = history(6);
		const first = f.send(flow, round('Choose how to open the page.', ...earlier, q('link', title)), ...earlier.map(item => pick(item.ref))).link!;
		f.send(flow, words(first, 'Use a separate omp popup to show the Flow page URL before each question picker opens.', { outcome: 'question', unresolved: 'Choose the words.' }));
		const preview = (text: string) => ({ kind: 'option-preview', text: `${text}\nhttp://127.0.0.1:51417/f/vstack/flow-url…\n\nEnter or Esc: go to the questions` });
		const { link } = f.send(flow, round(now, q('link', title, {
			again: first, brief: { asked_again_because: 'the popup replaces the planned card. Only its words are open.' },
			description: 'Today the agent writes the page link in the chat, where it is easy to miss. The new popup shows it before omp asks you something. You can click it, or press Enter to go straight to the questions. If the page is not running, the popup shows that error instead.',
			needs: [{ kind: 'option-preview', need: 'Compare the three popup titles.' }],
			options: [
				{ label: 'Just the page', does: 'The title is always “Flow page”.', recommended: 'Best for you, because the link is the first thing you see and the picker names the questions anyway.', gains: ['Always the same, so you recognise it at once.', 'Stays short: one title and one link.'], costs: ['Does not say which questions follow. You see that one step later, in the picker.'], preview: preview('Flow page') },
				{ label: 'The question numbers', does: 'The title names the questions that open next.', gains: ['You know which questions the link is for before you open it.', 'Helps when you come back and the popup is still open.'], costs: ['The title changes every time, so you have to read it.'], preview: preview('Q7 on the Flow page') },
				{ label: 'The task and stage', does: 'A second line names the task and the stage.', gains: ['Tells you which task asks, when several sessions are open.'], costs: ['Takes one more line, and a long task name wraps in a narrow pane.', 'Repeats what the page shows at its top.'], preview: preview(`Flow page\n${task} · Grill with docs`) },
			],
		})));
		return {
			url: `${flow.live.url}#${link}`,
			async act(page) { await page.keyboard.press('Home'); },
			async check(page) {
				await page.getByRole('heading', { name: title }).waitFor();
				await page.getByRole('list', { name: 'Choices' }).locator('pre').nth(2).filter({ hasText: task }).waitFor();
				await page.waitForFunction(() => window.scrollY === 0);
			},
		};
	};
}

export const questionMedia = {
	1: waiting, 2: waiting, 3: waiting, 4: drawingQuestion('answered'), 5: drawingQuestion('opened'), 7: pane, 8: pane,
	9: popup('One Flow page link in every session'),
	10: popup('One Flow page link in every session, also after an omp update'),
};
