import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import { secrets } from '../../../../plugin/skills/flow-page/scripts/live.ts';

const title = 'UI SDK and OpenPencil';
const goal = 'agents build web pages with UI SDK and hand over designs from OpenPencil.';
const design = {
	ref: 'design', prompt: 'Which steps read the live design file?',
	context: 'The live file is the one you still edit in OpenPencil. The agreed copy is the file you said yes to.',
	choices: [
		{ ref: 'design', label: 'Only the design step', detail: 'The other steps use the agreed copy.' },
		{ ref: 'all', label: 'Every step', detail: 'The build and the check read what is open in OpenPencil.' },
	], answer: { choice: 'design' }, explanation: 'The other steps use the agreed copy.',
};
const keys = {
	ref: 'keys', prompt: 'How many PikPak keys are used now?',
	choices: [{ ref: 'one', label: 'One' }, { ref: 'two', label: 'Two' }], answer: { choice: 'two' }, explanation: 'Each step has its own key.',
};
const quiz = { kind: 'result', shape: 'quiz', ref: 'practice', title: 'Design handoff', questions: [design, keys] };

export const scriptQuiz: ScreenFixture = f => {
	const flow = f.open(title, 'prototype', goal, 'PikPak’s own tool does the whole job.');
	const { practice } = f.send(flow, {
		kind: 'result', shape: 'script', title: 'PikPak returned an exact copy of the design',
		summary: 'The script saves a small test design, uploads it to your PikPak, downloads it again and compares both files. On 26 Nov all 43,988 bytes came back the same.',
		leaves: 'one test file in your PikPak. A second run adds a second copy, so delete them afterwards.',
		before: 'sign in to PikPak’s tool.', commands: 'cd ~/.vstack/tmp/vstack-a7925b/prototype/01a21255\nbun proto-handoff.ts',
		worked: 'the upload ends with `PHASE_TYPE_COMPLETE` and both files show the same code.',
	}, quiz);
	f.send(flow, { kind: 'quiz-attempt', question: `quiz-${practice}-r1-design`, answer: 'design' }, { kind: 'quiz-attempt', question: `quiz-${practice}-r1-keys`, answer: 'two' });
	f.send(flow, { ...quiz, revises: practice, change: { what: 'one PikPak key now does both jobs.', why: 'you chose it on 26 Nov.' }, questions: [design, { ...keys, answer: { choice: 'one' }, explanation: 'You changed to one key on 26 Nov.' }] });
	f.finish(flow);
	editStoredFlow(f.home, flow.flow, state => {
		state.results[0]!.captured = '2026-11-26T02:57:00Z';
		state.results[1]!.captured = '2026-11-26T19:10:00Z';
	});
	return {
		url: `${flow.live.url}#${flow.stage}`,
		async check(page) {
			await page.getByText('PHASE_TYPE_COMPLETE', { exact: true }).waitFor();
			await page.getByText('Your answer, now wrong. It was right until that day.').waitFor();
		},
	};
};

export const waitingQuiz: ScreenFixture = f => {
	const flow = f.open(title, 'prototype', goal);
	const { practice } = f.send(flow, quiz);
	const questions = quiz.questions.map(q => `quiz-${practice}-r1-${q.ref}`);
	const url = new URL(flow.live.url);
	return {
		url: `${url}#${questions[0]}`,
		async beforeOpen() {
			const response = await fetch(new URL('/.host/picker', url), {
				method: 'PUT', headers: { authorization: `Bearer ${secrets(f.home).control}`, 'content-type': 'application/json' },
				body: JSON.stringify({ key: decodeURIComponent(url.pathname.split('/')[2]!), session: 'quiz-fixture', picker: flow.flow,
					flow: flow.flow, stage: flow.stage, questions, expires: Date.now() + 30_000 }),
			});
			if (!response.ok) throw Error(`Quiz presence: ${response.status}`);
		},
		async act(page) { await page.waitForFunction(() => 'flowReaderAgent' in window); await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('heading', { name: design.prompt }).waitFor();
			await page.getByRole('status').filter({ hasText: 'You can skip it.' }).waitFor();
			await page.waitForFunction(() => window.scrollY === 0);
		},
	};
};
