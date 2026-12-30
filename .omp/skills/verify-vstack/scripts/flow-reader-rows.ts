import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { history, pick, round } from './flow-reader-stage-cases.ts';

const task = 'UI SDK and OpenPencil';
const goal = 'agents build web pages with UI SDK and hand over designs from OpenPencil.';

export const comparison: ScreenFixture = f => {
	const flow = f.open(task, 'compare-attempts', goal, 'The spec is built on plan C.');
	const alternatives = ['a', 'b', 'c'].map(ref => ({ ref, name: `[Plan ${ref.toUpperCase()}](https://example.org/plans/${ref})` }));
	const criteria = [
		{ ref: 'test', name: 'Can it be tested for real?' },
		{ ref: 'fit', name: 'Does it fit what you decided before?' },
		{ ref: 'simple', name: 'Do other skills stay simple?' },
		{ ref: 'once', name: 'writing each rule once' },
		{ ref: 'breaks', name: 'what happens when a tool breaks' },
	];
	const findings = [
		['It is not sure which app to test in.', 'It has no test that agents find the skill.', 'Everything it says has a test that can run.'],
		['It would add a ready-made style file. You decided against one.', 'Each skill gets its own version. You decided on one version for each project.', 'It records versions best, but asks again if the Flow page moves to UI SDK.'],
		['It leaves open whether the skills copied from Matt must change.', 'No other skill has to change.', 'No other skill has to change.'],
	];
	const scores = [[4, 4, 5], [3, 3, 4], [4, 5, 5], [5, 5, 5], [5, 5, 5]];
	const title = 'Plan C won: you can test everything it says';
	const { plans } = f.send(flow, {
		kind: 'result', ref: 'plans', label: 'Plans compared', shape: 'comparison', title, max_score: 5, alternatives, criteria,
		assessments: criteria.flatMap(({ ref, name }, i) => alternatives.map((side, j) => ({
			alternative: side.ref, criterion: ref, score: scores[i]![j], finding: findings[i]?.[j] ?? name,
		}))),
		verdict: { outcome: 'chosen', alternative: 'c', reason: 'With plan C you get a test for everything the two skills should do. A and B leave a part of that open. The agent gave the points and chose plan C.' },
		method: '**How the plans were made:** three agents each wrote one without seeing the others. All three share one idea: one small skill for UI SDK, one for OpenPencil, and the spec carries the agreed design. You decided that part yourself in Q5.',
		limits: 'The agents used the same model, so their agreement proves less than it seems.',
	});
	f.finish(flow);
	const grill = f.stage(flow, 'grill-with-docs');
	const questions = history(5).map((q, i) => i === 4 ? { ...q, results: [plans] } : q);
	f.send(grill, round('The plans are ready.', ...questions), ...questions.map(q => pick(q.ref)));
	f.finish(grill);
	editStoredFlow(f.home, flow.flow, state => { state.results[0]!.captured = '2026-11-25T18:09:00Z'; });
	return {
		url: `${flow.live.url}#${plans}`,
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('heading', { name: title, exact: true }).waitFor();
			await page.getByRole('link', { name: 'Q5 in Grill with docs' }).waitFor();
			await page.getByText(/All three also got/).waitFor();
		},
	};
};

export const tickets: ScreenFixture = f => {
	const flow = f.open(task, 'to-tickets', goal);
	const title = 'What gets built, in four tickets';
	const { tickets } = f.send(flow, { kind: 'status', verdict: 'Four tickets are ready.', sentence: 'The build starts with #618.' }, {
		kind: 'result', ref: 'tickets', shape: 'table', title, label: 'Tickets',
		summary: 'They ship together in one pull request. A ticket starts when the one it waits for is done.',
		columns: ['No.', 'Ticket', 'What you get', 'Starts after', 'Size'],
		rows: [
			['#618', 'UI SDK skill', 'Agents know UI SDK without you naming it.', 'nothing', 'medium'],
			['#619', 'UI SDK in web guidance', 'New web pages use UI SDK, styled with your colours. Proven in a new Nuxt and a new Vue app.', '#618', 'large'],
			['#620', 'OpenPencil design work', 'Agents design in the document you name and map it to UI SDK parts.', '#618', 'medium'],
			['#621', 'Design files in PikPak', 'The design you agree on is stored and checked, so the build cannot use another one.', '#620', 'large'],
		].map(cells => ({ cells })),
	});
	f.finish(flow);
	editStoredFlow(f.home, flow.flow, state => { state.results[0]!.captured = '2026-11-26T03:31:00Z'; });
	return {
		url: `${flow.live.url}#${tickets}`,
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('heading', { name: title, exact: true }).waitFor();
			await page.getByRole('row').filter({ hasText: 'Design files in PikPak' }).waitFor();
		},
	};
};

export const timeline: ScreenFixture = f => {
	const flow = f.open(task, 'implement-spec', goal);
	const event = (time: string, title: string, text: string, detail: string, state = 'succeeded', evidence?: string) => ({
		time: `2026-11-26T${time}:00Z`, title, outcome: { state, text }, detail, evidence,
	});
	const title = 'Four tickets built, three failures dealt with';
	const { steps } = f.send(flow, { kind: 'status', verdict: 'Pull request #631 is ready.', sentence: 'The agent merges it next.' }, {
		kind: 'result', ref: 'steps', shape: 'timeline', title, label: 'Build steps',
		summary: 'Both skills work. Two failures were repaired, and you settled the third one with one PikPak key.\n\n**Not covered by the final check:** the live upload to your PikPak. The build had tested it, and you chose in Q9 not to run it twice.',
		entries: [
			event('03:38', 'Target set: ship the pull request', 'done', 'The four tickets ship as one change.'),
			...Array.from({ length: 37 }, (_, i) => ({ title: `Build check ${i + 1}`, outcome: 'noted' })),
			event('11:35', '#620 failed its first real test', 'failed, then repaired', 'The design server was switched off on purpose. The skill noticed, but the test agent then tried to reach the server by hand. The rule now says: stop and report.', 'succeeded', '[Test notes](https://example.org/notes)'),
			event('13:43', '#621: the key meant only for reading could upload', 'failed, then you chose one key', 'The build uses one key.', 'picked'),
			event('16:55', 'Final check, first try: the test itself had a gap', 'failed, then repaired', 'The test now covers the missing case.'),
			event('17:40', 'Final check, second try, in 3 steps', 'all 19 parts passed', 'The live upload was not repeated.'),
			event('18:10', 'Pull request #631 ready to merge', 'done', 'The second check passed.'),
		],
	});
	f.finish(flow);
	editStoredFlow(f.home, flow.flow, state => { state.results[0]!.captured = '2026-11-26T18:10:00Z'; });
	return {
		url: `${flow.live.url}#${steps}`,
		async act(page) {
			await page.getByRole('button', { name: /#620 failed/ }).click();
			await page.getByRole('heading', { name: title, exact: true }).click();
			await page.keyboard.press('Home');
		},
		async check(page) {
			await page.getByRole('link', { name: 'Test notes' }).waitFor();
			await page.getByRole('button', { name: /Show all 43 steps/ }).waitFor();
		},
	};
};
