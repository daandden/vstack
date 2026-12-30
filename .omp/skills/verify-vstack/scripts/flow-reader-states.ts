import { join } from 'node:path';
import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import { historical, option, pick, q, round } from './flow-reader-stage-cases.ts';

const title = 'UI SDK and OpenPencil';
const goal = 'agents build web pages with UI SDK and hand over designs from OpenPencil.';
const working = 'The agent works on the prototype.';
const shell = join(import.meta.dir, '../../../../plugin/skills/flow-page/reader/index.html');

function opening(unavailable: boolean): ScreenFixture {
	return f => {
		const { live: { url } } = f.open(title, 'grill-with-docs', goal, working);
		return {
			url,
			async beforeOpen(page) {
				if (unavailable) {
					await page.goto(url);
					await page.waitForFunction(() => 'flowReaderAgent' in window);
					await page.route(new URL('content', url).href, route => route.abort('connectionrefused'));
				} else await page.route(new URL('versions', url).href, async () => { await page.waitForEvent('close', { timeout: 0 }); });
				await page.route(url, route => route.fulfill({ path: shell, contentType: 'text/html' }));
			},
			async check(page) {
				await page.waitForFunction(() => 'flowReaderAgent' in window);
				if (unavailable) await page.getByRole('alert').getByText('flow-page bound').waitFor();
				else await page.getByRole('status').filter({ hasText: 'Opening the page…' }).waitFor();
			},
		};
	};
}

const stopped: ScreenFixture = f => {
	const flow = f.open(title, 'grill-with-docs', goal, working);
	const question = 'How do agents reach your PikPak?';
	f.send(flow, round(working, q('access', question)));
	return {
		url: `${flow.live.url}#${flow.stage}`,
		async act(page) {
			await page.getByRole('heading', { name: question }).waitFor();
			await page.route(new URL('versions', flow.live.url).href, route => route.abort('connectionrefused'));
		},
		async check(page) {
			await page.getByText('The page server stopped.').waitFor();
			await page.getByRole('heading', { name: question }).waitFor();
		},
	};
};

const newer: ScreenFixture = f => {
	const flow = f.open(title, 'grill-with-docs', goal, working);
	return {
		url: `${flow.live.url}#${flow.stage}`,
		async act(page) {
			await page.route(new URL('versions', flow.live.url).href, async route => {
				const response = await route.fetch();
				await route.fulfill({ json: { ...await response.json(), readerGeneration: 'new-reader' } });
			});
		},
		async check(page) { await page.getByText(/^A newer version of this page/).waitFor(); },
	};
};

const answered: ScreenFixture = f => {
	const flow = f.migrate(`earlier-${crypto.randomUUID()}`, historical(9));
	const question = 'How do agents reach your PikPak?';
	const { access } = f.send(flow, { kind: 'goal', text: goal }, { kind: 'status', sentence: working }, round(working, q('access', question, {
		options: [option('PikPak’s tool with two keys', 'The download key cannot write.', 'You manage two keys.'), option('One key', 'One key to manage.', 'Downloads use a key that can write.')],
	})));
	return {
		url: `${flow.live.url}#${flow.stage}`,
		async act(page) {
			await page.getByRole('heading', { name: question }).waitFor();
			f.send(flow, pick(access!), { kind: 'status', sentence: 'The agent continues with PikPak’s tool and two keys.' });
		},
		async check(page) {
			await page.getByRole('button', { name: /Q10 .*You: PikPak’s tool with two keys/, expanded: false }).waitFor();
		},
	};
};

const started: ScreenFixture = f => {
	const flow = f.open(title, 'prototype', goal, 'The agent tests PikPak’s tool and rclone.');
	return { url: `${flow.live.url}#${flow.stage}`, async check(page) { await page.getByText('Nothing to read yet.').waitFor(); } };
};

const empty: ScreenFixture = f => {
	const flow = f.open(title, 'grill-with-docs', goal, working);
	return { url: `${flow.live.url}#topics`, async check(page) { await page.getByText('No topics yet.').waitFor(); } };
};

const unordered: ScreenFixture = f => {
	const label = 'Background: early notes on the design files';
	const flow = f.migrate('early-notes', [
		{ type: 'page', id: 'page', title },
		{ type: 'stage', id: 'grill', skill: 'grill-with-docs', state: 'in-progress', order: 1 },
		{ type: 'topic', id: 'files', title: label, summary: 'The design files live on this Mac.', body: 'The agent needs a shared copy.', sources: ['Design notes'] },
	]);
	f.send(flow, { kind: 'goal', text: goal });
	return {
		url: `${flow.live.url}#topics`,
		async check(page) {
			await page.getByText(/their order is unknown/).waitFor();
			await page.getByRole('button', { name: label, expanded: false }).waitFor();
		},
	};
};

const closed: ScreenFixture = f => {
	const flow = f.open(title, 'implement-spec', goal, working);
	f.send(flow, { kind: 'end-state', requested: 'shipped' }, { kind: 'pr', url: 'https://example.test/vstack/pull/631', state: 'merged' });
	f.send(flow, { kind: 'end-state', reached: 'shipped', evidence: ['#631 merged'], have_now: ['Agents build web pages with UI SDK.'] });
	f.finish(flow);
	f.close(flow);
	editStoredFlow(f.home, flow.flow, state => { state.lifecycle[0]!.time = '2026-11-26T18:19:00Z'; });
	return { url: flow.live.url, async check(page) { await page.getByText('Closed on 26 Nov 18:19.').waitFor(); } };
};

const ended: ScreenFixture = f => {
	const flow = f.open(title, 'implement-spec', goal, 'One agent is building.');
	const ticket = (id: string, name: string, state: string, blockers: string[]) => ({ id, title: name, url: `https://example.test/${id}`, state, blockers });
	f.send(flow, { kind: 'wayfinder', tickets: [
		ticket('618', 'UI SDK skill', 'resolved', []), ticket('619', 'UI SDK in web guidance', 'resolved', ['618']), ticket('620', 'OpenPencil design work', 'claimed', ['618']),
	] });
	f.cli(['session', 'ended']);
	return {
		url: `${flow.live.url}#${flow.stage}`,
		async check(page) {
			await page.getByText('Stopped, and only you can start it again.').waitFor();
			await page.getByRole('button', { name: 'Needs you · 1' }).waitFor();
		},
	};
};

const stoppedByUser: ScreenFixture = f => {
	const flow = f.open(title, 'grill-with-docs', goal, working);
	f.cli(['stop', '--flow', flow.flow, '--why', 'Nothing was shipped.', '--kept', 'The branch and all decisions are kept.']);
	editStoredFlow(f.home, flow.flow, state => { state.lifecycle[0]!.time = '2026-11-26T14:10:00Z'; });
	return { url: flow.live.url, async check(page) { await page.getByText('You stopped this on 26 Nov 14:10.').waitFor(); } };
};

const reopened: ScreenFixture = f => {
	const flow = f.open(title, 'implement-spec', goal, working);
	f.finish(flow);
	f.close(flow);
	f.cli(['reopen', '--flow', flow.flow, '--for', 'a repair', '--skill', 'implement', '--status', 'The agent repairs the upload.']);
	editStoredFlow(f.home, flow.flow, state => { state.lifecycle[1]!.time = '2026-11-26T19:02:00Z'; });
	return { url: flow.live.url, async check(page) { await page.getByText('Opened again on 26 Nov 19:02').waitFor(); } };
};

export const readerStates: Record<string, ScreenFixture> = {
	'Just opened': opening(false),
	'The page server is not running': opening(true),
	'The server stops while you read': stopped,
	'A newer version is ready': newer,
	'You answered in the picker while the page was open': answered,
	'A stage has just started': started,
	'The task is closed': closed,
	'The agent’s session ended before the work was done': ended,
	'You stopped the task yourself': stoppedByUser,
	'The task was opened again': reopened,
	'No topics yet': empty,
	'Old entries without an order': unordered,
};
