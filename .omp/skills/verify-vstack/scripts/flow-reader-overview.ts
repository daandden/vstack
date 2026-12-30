import type { Page } from 'playwright-core';
import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import type { Fixture, Receipt } from './flow-reader-capture.ts';
import { answer, nameSkills, retry, settledDesign } from './flow-reader-finished.ts';
import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { doc, pick, q, round } from './flow-reader-stage-cases.ts';

type Build = Pick<Fixture, 'home' | 'stage' | 'send'>;
const news = 'New since you last looked';
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const finish = (result: string, meaning?: string[]) => ({ kind: 'stage', state: 'finished', result, meaning });
const settled = (count: number, prefix: string) => {
	const questions = Array.from({ length: count }, (_, i) => q(`${prefix}-${i}`, `Accept ${prefix} step ${String.fromCharCode(65 + i)}?`));
	return { questions, picks: questions.map(item => pick(item.ref)) };
};
const assumed = (count: number, prefix: string) => Array.from({ length: count }, (_, i) => ({
	kind: 'assumed', decision: `${prefix} choice ${i + 1}`, pick: `Keep the ${prefix.toLowerCase()} route.`, why: 'It follows the agreed design.',
}));

/** Opens the page once, closes it, and only then records what the reader finds on the next visit. */
const returning = (url: string, change: () => void) => async (page: Page) => {
	await page.goto(url);
	await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith('flow-visit:')));
	if (await region(page, news).count()) throw Error('The first visit already lists news');
	await page.goto('about:blank');
	change();
};

function build(f: Build, flow: Receipt) {
	f.send(f.stage(flow, 'compare-attempts'), finish('Plan C won'));
	const prototype = settled(3, 'prototype');
	const stage = f.stage(flow, 'prototype');
	const { 'prototype-2': through } = f.send(stage, round('The prototype works.', ...prototype.questions), ...prototype.picks);
	f.send(stage, { kind: 'status', sentence: 'PikPak’s own tool works.', answers: { through, result: 'use PikPak’s own tool' } }, finish('PikPak’s own tool works', ['The build uses it.']));
	const spec = f.stage(flow, 'to-spec');
	const refs = f.send(spec, doc('spec', 'Spec: UI SDK and OpenPencil'));
	f.send(spec, finish('spec #616, third version'));
	f.send(f.stage(flow, 'to-tickets'), finish('4 tickets'));
	return refs.spec!;
}
const tickets = (states: string[], waits_for?: string) => ([
	['618', 'UI SDK skill', []], ['619', 'UI SDK in web guidance', ['618']], ['620', 'OpenPencil design work', ['618']], ['621', 'Design files in PikPak', ['620']],
] as const).map(([id, title, blockers], i) => ({ id, title, blockers, url: `https://example.test/issues/${id}`, state: states[i], ...(id === '621' ? { waits_for } : {}) }));

export const running: ScreenFixture = f => {
	const { flow, ids, second, keys } = settledDesign(f, 'use UI SDK and PikPak');
	const spec = build(f, flow);
	const now = 'which PikPak keys we use, because the key meant only for reading can upload.';
	const stage = f.stage(flow, 'implement-spec');
	const work = settled(6, 'build');
	const earlier = f.send(stage, ...assumed(3, 'Build'), round('The build starts.', ...work.questions), ...work.picks);
	const refs = f.send(stage,
		{ kind: 'status', verdict: 'You decide:', sentence: now, answers: { through: earlier['build-5'], result: 'real tests and PikPak allowed' } },
		{ kind: 'plan', next: ['Code review', 'Ship'] }, round(now, q('keys', 'The key meant only for reading can upload. Which keys do we use?')),
		{ kind: 'wayfinder', tickets: tickets(['resolved', 'resolved', 'claimed', 'claimed'], 'keys') },
		{ kind: 'task', title: 'Build the four tickets', state: 'active' });
	nameSkills(f.home, flow.flow, ids.name!, second.design!);
	// The agreed Stages menu holds a finished Stage from before its result was recorded.
	editStoredFlow(f.home, flow.flow, state => {
		const [grill] = state.stages;
		grill!.answers = { through: keys, result: grill!.result! };
		delete grill!.result;
	});
	return {
		url: flow.live.url,
		diagram: { agreed: '.only-w svg', reader: '.tickets .diagram' },
		beforeOpen: returning(flow.live.url, () => f.send(stage,
			{ kind: 'wayfinder', tickets: tickets(['resolved', 'resolved', 'resolved', 'claimed'], refs.keys) },
			{ kind: 'result', ref: 'fix', shape: 'code', label: '#621, spec', title: 'The build now uses the exact file you approved',
				entries: [{ file: 'spec', diff: '@@ -1 +1 @@\n-Save the document, then record its fingerprint.\n+Record the fingerprint of the file you agreed to.\n' }] },
			{ kind: 'corrects', target: spec, replacement: 'fix', reason: 'A save changes the file.' })),
		async check(page) {
			await region(page, news).getByText('OpenPencil design work is done').waitFor();
			await page.getByRole('link', { name: 'Implement spec, needs you' }).waitFor();
			await page.getByRole('link', { name: 'Open Implement spec Q7' }).waitFor();
			const map = page.getByRole('img', { name: /waits for you/ });
			if (page.viewportSize()!.width > 560) await map.locator('svg').waitFor();
			else await page.getByRole('link', { name: '#621', exact: true }).waitFor();
			await page.getByRole('button', { name: /^Grill with docs 10 answers/, expanded: false }).waitFor();
		},
	};
};

const shipped: ScreenFixture = f => {
	const { flow, ids, second, keys } = settledDesign(f, 'use UI SDK and PikPak');
	build(f, flow);
	const stage = f.stage(flow, 'implement-spec');
	const work = settled(6, 'build'), rest = settled(2, 'proof');
	f.send(stage, ...assumed(3, 'Build'), round('The build starts.', ...work.questions), ...work.picks,
		{ kind: 'wayfinder', tickets: tickets(['resolved', 'resolved', 'resolved', 'resolved']) });
	f.send(stage, round('One key works.', answer('one', 'How many keys should the tool use?', 'one key', retry(keys, 'One key now works.')), ...rest.questions), pick('one'), ...rest.picks,
		finish('use one PikPak key', ['Agents use one key.']));
	f.send(f.stage(flow, 'code-review'), ...assumed(3, 'Review'), { kind: 'result', shape: 'review', title: 'Seven problems found', axes: [
		{ axis: 'standards', status: 'findings' }, { axis: 'spec', status: 'clean', reason: 'It follows the spec.' }, { axis: 'blast-radius', status: 'clean', reason: 'Nothing else changes.' }],
		entries: Array.from({ length: 7 }, (_, i) => ({ axis: 'standards', title: `Problem ${i + 1}`, label: 'issue', blocking: true, impact: 'The page could be wrong.', action: 'Repair it.', evidence: `Test ${i + 1}`, location: `Step ${i + 1}`, repair: 'fixed' })) },
		finish('7 problems found, all fixed', ['The build can ship.']));
	f.send(f.stage(flow, 'ship'), { kind: 'pr', title: 'Pull request with both skills', url: 'https://example.test/vstack/pull/631', state: 'merged' },
		{ kind: 'end-state', requested: 'shipped', reached: 'shipped', evidence: ['#631 is merged.'], have_now: [
			'Ask for a web page and agents build it with UI SDK. Existing pages stay as they are.',
			'Agree on a design in OpenPencil and the exact file is kept in your PikPak. The build and the check both use that file.',
			'The Flow page itself did not move to UI SDK. You left that for its own spec.',
		] }, finish('Agents now get both skills.'));
	nameSkills(f.home, flow.flow, ids.name!, second.design!);
	editStoredFlow(f.home, flow.flow, state => { state.progress!.reached!.time = '2026-11-26T18:19:00Z'; });
	return {
		url: flow.live.url,
		diagram: { agreed: '.only-w svg', reader: '.tickets .diagram' },
		async act(page) {
			await page.getByRole('button', { name: /^Grill with docs/ }).click();
			await page.getByText('What you have now', { exact: true }).click();
			await page.keyboard.press('Home');
		},
		async check(page) {
			await page.getByRole('status').filter({ hasText: 'Shipped on 26 Nov.' }).waitFor();
			await page.getByRole('link', { name: '#631 · merged →' }).waitFor();
			await page.getByRole('button', { name: /^Grill with docs/, expanded: true }).waitFor();
			await page.getByRole('link', { name: 'Implement spec Q7' }).waitFor();
			await page.getByRole('img', { name: /UI SDK skill/ }).locator('svg').waitFor();
			await page.waitForFunction(() => scrollY === 0);
		},
	};
};

const decisions = [
	['115', 'What is the core of vstack?', 'Matt’s skills'], ['117', 'Do the always-on rules stay on?', 'Two stay, one is deleted'],
	['120', 'Where does `vstack-clean` go?', 'It becomes a command'], ['122', 'Which of the five loose Addons stay?', '`architect` goes'],
	['123', 'How do the four writing skills merge?', 'Three merge, one stays'],
] as const;
const manyTickets: ScreenFixture = f => {
	const flow = f.open('Matt skills as the core', 'wayfinder', 'decide how Matt’s skills and the Addons fit together. An Addon is extra knowledge for one kind of work.');
	const map = (last: string) => ({ kind: 'wayfinder', tickets: [
		['116', 'When does a Matt skill count as running?', 'claimed'], ['121', 'How do principles fit the Addon model?', 'blocked'],
		['118', 'Which skill takes a request that is not a build?', 'frontier'], ['119', 'Rework the update and edit scripts?', 'frontier'],
		['124', 'How does the merged Addon for updates work?', 'frontier'], ['125', 'Apply a lesson outside the repo?', 'frontier'],
		...decisions.map(([id, title]) => [id, id === '123' ? 'Three writing skills merge into one' : title, id === '123' ? last : 'resolved']),
	].map(([id, title, state]) => ({ id, title, state, url: `https://example.test/issues/${id}`, blockers: id === '121' ? ['116'] : [], ...(id === '116' ? { now: 'working' } : {}) })) });
	f.send(flow, finish('11 tickets'));
	for (const [id, title, label] of decisions) {
		const ticket = f.stage(flow, 'wayfinder', '--ticket', id);
		f.send(ticket, round('The facts are in.', answer(`t${id}`, title, label)), pick(`t${id}`), finish(label, [`${label}.`]));
	}
	const current = f.stage(flow, 'wayfinder', '--ticket', '116', '--status', 'The agent works out when a Matt skill counts as running.');
	f.send(current, map('claimed'), { kind: 'plan', later: [
		'How Addons that are flows today become knowledge', 'Where vstack keeps the questions it uses to pick an Addon',
		'How specs and tickets point to an Addon', 'The switch itself: README, register and version',
	] });
	return {
		url: flow.live.url,
		beforeOpen: returning(flow.live.url, () => f.send(current, map('resolved'))),
		async check(page) {
			await region(page, news).getByRole('link', { name: 'decided →' }).waitFor();
			await region(page, 'Where it stands').getByText('5 of 11 decided').waitFor();
			await region(page, 'Later, not a ticket yet').waitFor();
		},
	};
};

export const overviewFixtures = { 20: running, 21: shipped, 22: running, 23: running, 31: manyTickets, 32: manyTickets };
