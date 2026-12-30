import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { history, pick, q, round } from './flow-reader-stage-cases.ts';

const goal = 'clean old vstack files from one screen instead of a long picker.';
const note: ScreenFixture = f => {
	const now = 'The agent looks at how the /goto popup works and follows it.';
	const flow = f.open('Cleanup screen in Tern', 'grill-with-docs', goal, now);
	const { screen } = f.send(flow, round(now, q('screen', 'Where should the cleanup screen live?', {
		description: 'Today `/vstack-clean` prints a long list and then asks about each item in the picker. You asked for one screen where you tick items and press Delete. Deleted files cannot come back, so it matters which program asks you to confirm.',
		options: [
			{ label: 'In Tern, as its own screen', does: 'A table with checkboxes and one Delete button.', recommended: 'Best for you, because you see everything before you delete anything.', gains: ['One screen replaces the list and the picker.', 'Works without an omp session.'], costs: ['A second place that confirms deletion.', 'A new part to maintain in the Tern plugin.'] },
			{ label: 'A card inside omp', does: 'The list becomes a card. The picker still asks.', gains: ['Smallest change: only the list gets a new look.'], costs: ['You still answer item by item, and that was the reason for this task.'] },
			{ label: 'A page in the browser', does: 'The Flow page host shows the list and deletes.', gains: ['Works in every terminal, also without Tern.'], costs: ['The page gets its first button that destroys files. Until now it only shows things.'] },
		],
	})));
	f.send(flow, { ...pick(screen!), notes: [{ option: 'A', text: 'i prefer popup pane like current go to pane from tern plugins repo', reading: 'option A, opened as a popup like `/goto`, not as a pane that stays open.' }] });
	return {
		url: `${flow.live.url}#${flow.stage}`,
		async act(page) { await page.getByRole('button', { name: /^Q1 Where should/ }).click(); },
		async check(page) {
			await page.getByRole('button', { name: /You: In Tern, as its own screen with a note/, expanded: true }).waitFor();
			await page.getByText('The agent reads this as:').waitFor();
		},
	};
};

const reopened: ScreenFixture = f => {
	const now = 'What you wrote in Q3 does not fit agent decision D1.';
	const flow = f.open('Cleanup screen in Tern', 'grill-with-docs', goal, now);
	const decisions = ['keep the old list there', 'use a popup', 'show file sizes', 'sort by age', 'confirm deletion', 'keep active files', 'show paths'];
	const prior = decisions.map((decision, i) => q(`earlier-${i}`, `Should cleanup ${decision}?`));
	const refs = f.send(flow, ...decisions.map((decision, i) => ({ kind: 'assumed', ref: `d-${i}`, decision, pick: `to ${decision}.`, why: 'This follows the current picker.' })), round(now, ...prior));
	f.send(flow, ...prior.map((item, i) => i !== 2 ? pick(refs[item.ref]!) : {
		...pick(refs[item.ref]!), notes: [{ option: 'A', text: 'i prefer use open the popup using /vstack-clean only, make this tern only command is ok', reading: 'Tern only is fine. You did not say whether the old list should go away in other terminals.' }],
	}));
	f.send(flow, round(now, q('terminal', 'What should /vstack-clean do outside Tern?', {
		reopens: refs['d-0'], reopened_by_answer: refs['earlier-2'],
		description: 'Today the command prints a list and asks about each item. In Tern, the new popup replaces that. A plain terminal cannot show the popup, for example when you work over SSH.',
		options: [
			{ label: 'Say that it needs Tern, and stop', does: 'Nothing is deleted outside Tern. The old list and its code go away.', recommended: 'Best here, because deleting cannot be undone and one place should confirm it.', gains: ['One way to clean, with one confirmation to get right.', 'The old list and its tests go away.'], costs: ['No cleanup over SSH or in a plain terminal. You have to open Tern for it.'] },
			{ label: 'Keep the old list there', as_today: true, does: 'Tern shows the popup. Every other terminal shows the list and the questions as today.', gains: ['You can still clean over SSH and in a plain terminal.'], costs: ['Two ways to confirm a deletion. A mistake in either one deletes files for good.', 'Both have to be tested after every change.'] },
		],
	})));
	return {
		url: `${flow.live.url}#${flow.stage}`,
		async check(page) {
			await page.getByText('Q8 · Was agent decision D1').waitFor();
			await page.getByRole('link', { name: 'see them' }).waitFor();
		},
	};
};

function contentsPreview(side: boolean) {
	const x = side ? 164 : 24, width = 532 - x;
	const list = ['Q1 Move the page?', 'Q2 Which list?', 'Q3 Which keys?'];
	if (side) list.push('Decisions');
	return `<svg xmlns="http://www.w3.org/2000/svg" width="772" height="237" viewBox="0 0 772 237" font-family="IosevkaTerm Nerd Font Mono,monospace" font-size="11" fill="#a6adc8">
<rect width="772" height="237" rx="6" fill="#1e1e2e"/><g transform="translate(16 16) scale(1.331)">
<rect x="0.5" y="0.5" width="555" height="153" rx="5" fill="#1e1e2e" stroke="#45475a"/><text x="12" y="20">Task / Stage</text>
<rect x="${x - 12}" y="32" width="${width + 24}" height="112" rx="5" fill="#181825"/>
<text x="${x}" y="54" fill="#cdd6f4" font-weight="600">The question</text>
<rect x="${x}" y="66" width="${width}" height="6" rx="3" fill="#313244"/><rect x="${x}" y="81" width="${width - 36}" height="6" rx="3" fill="#313244"/>
<rect x="${x}" y="100" width="${width}" height="34" rx="5" fill="#1e1e2e" stroke="#45475a"/><text x="${x + 12}" y="121">figure</text>
<g transform="translate(${side ? '12 54' : '334 48'})">
${side ? '' : '<rect x="-12" y="-22" width="222" height="108" rx="5" fill="#181825" stroke="#89b4fa"/>'}
<text fill="#cdd6f4" font-weight="600">Contents${side ? '' : ', after g'}</text>
${list.map((label, i) => `<text y="${22 + 20 * i}">${label}</text>`).join('')}
</g></g></svg>`;
}

const unanswered: ScreenFixture = f => {
	const now = 'No answer is never taken as a yes, so the agent waits.';
	const flow = f.open('Flow page rewrite', 'grill-with-docs', 'a Flow page you can read in seconds.', now);
	const title = 'Where does the list of contents go on a narrow page?';
	const earlier = history(10);
	earlier[1] = q('contents', title);
	earlier[3] = q('upload', 'May the agent upload the design with your PikPak login?', { short_name: 'upload with your login' });
	earlier[5] = q('approval', 'Should the approval step show the page link too?');
	earlier.push(...['menu', 'bar', 'zoom', 'theme'].map(name => q(name, `Keep the current ${name}?`)), q('archive', 'What do you approve before old decisions are archived?'));
	const refs = f.send(flow, round(now, ...earlier));
	const blank = (ref: string, status: string) => ({ kind: 'answer', question: refs[ref], response: { status } });
	f.send(flow, ...earlier.filter(item => !['contents', 'upload', 'approval', 'archive'].includes(item.ref)).map(item => pick(refs[item.ref]!)),
		blank('contents', 'cancelled'), blank('upload', 'timed-out'), { kind: 'retire', question: refs.archive, reason: 'a copy of Q10' });
	f.send(flow, blank('approval', 'empty'));
	const samples = ['popup', 'beside'].map((ref, i) => {
		const path = `${ref}.svg`;
		f.file(path, contentsPreview(i === 1));
		return { kind: 'attachment', type: 'svg', ref, path, caption: i ? 'Contents beside the question' : 'Contents over the question', origin: 'Contents layout preview' };
	});
	f.send(flow, ...samples, { kind: 'status', verdict: 'Three questions still need you.', sentence: now }, round(now, q('again', title, {
		again: refs.contents, brief: { asked_again_because: 'You closed the picker.' },
		description: 'The new page has no list of contents yet. Your page is about 880 px wide, and a list beside the text would take 184 px of that. For example, a question with two options then gets about 230 px longer.',
		needs: [{ kind: 'option-preview', need: 'Compare the space left for the question.' }],
		options: [
			{ label: 'Hidden until you press g', does: 'Pressing `g` opens the list over the text, and `Esc` closes it.', recommended: 'Best for you, because you read in half a screen.', gains: ['Text and figures keep the whole width.'], costs: ['You need a key press to see the list, and you have to remember the key.'], preview: { kind: 'option-preview', attachment: 'popup' } },
			{ label: 'Always beside the text', does: 'The list stays visible on the left.', gains: ['You always see where you are and what comes next.'], costs: ['Text and figures get narrower, so you scroll more in every question.'], preview: { kind: 'option-preview', attachment: 'beside' } },
		],
	})));
	return {
		url: `${flow.live.url}#${flow.stage}`,
		preview: { agreed: '.canvas', reader: 'ol .decision-visual' },
		async check(page) {
			await page.getByText('Q2 · Asked again: you closed the picker').waitFor();
			await page.getByRole('button', { name: /Q15 .*taken back/ }).waitFor();
			await page.getByRole('img', { name: 'Contents beside the question' }).waitFor();
		},
	};
};

export const answerHistory: Record<number, ScreenFixture> = { 17: note, 18: note, 19: reopened, 44: unanswered };
