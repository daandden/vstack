import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { button, themes, unfold, type Fixture } from './flow-reader-capture.ts';
import { option, pick, q, round, topic } from './flow-reader-stage-cases.ts';
import variants from './flow-reader-results.json';

export { stages } from './flow-reader-stage-cases.ts';
const title = 'Recommend UI SDK for web UI, design in OpenPencil, ship the ui-sdk skill';
const now = 'The saved design is ready to review.';

export async function results(f: Fixture, filter?: string) {
	const cases = variants.filter(c => !filter || filter.split(',').includes(c.kind));
	if (!cases.length) throw Error(`No Result fixture matches ${filter}`);
	f.file('handoff.mmd', 'flowchart LR\n a[OpenPencil] --> b[One skill] --> c[(Approved copy)] --> d[Later steps]\n');
	f.file('proto.html', '<!doctype html><title>Card draft</title><details><summary>Earlier in this Stage</summary>One earlier item</details>');
	f.file('trace.json', '{"fixture":"reader","event":"opened"}\n');
	if (cases.some(c => c.kind === 'attachments')) {
		for (const [duration, args] of [['0.1', ['-frames:v', '1', 'card.png']], ['1', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', 'walk.mp4']]] as const) {
			const media = Bun.spawnSync(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=0x313244:s=320x180:d=${duration}`, ...args], { cwd: join(f.out, 'project'), stdout: 'pipe', stderr: 'pipe' });
			if (media.exitCode) throw Error(`ffmpeg fixture: ${media.stderr}`);
		}
	}
	for (const c of cases) {
		try {
			const flow = f.open(title, 'to-spec');
			const items = c.items;
			let target: string;
			if (c.kind === 'summary') {
				const fixtures = Array.from({ length: 10 }, (_, i) => q(`summary-choice-${i + 1}`, `Keep the recorded approach for item ${i + 1}?`));
				const refs = f.send(flow, round(now, ...fixtures), ...fixtures.map(item => pick(item.ref)), ...fixtures.map((_, i) => ({ kind: 'assumed', decision: `Apply the settled setting for item ${i + 1}`, pick: `Use setting ${i + 1}.`, why: 'The saved design names it.' })));
				target = f.send(flow, { kind: 'close', ref: 'example', decisions: fixtures.map((item, i) => ({ question: refs[item.ref], text: `Keep approach ${i + 1}.` })) }).example;
			} else {
				const published = f.send(flow, ...items);
				target = published.example;
				if (c.kind === 'document') {
					const previous = items.at(-1)!;
					f.send(flow, { ...previous, ref: 'revision', revises: target, attachments: [published.drawing], summary: 'New web work uses UI SDK. Agree a saved file before building starts.' });
				}
			}
			f.finish(flow);
			const family = c.family ?? c.kind;
			const alternate = c.state === 'no-storage' ? await chromium.launch({ headless: true, args: ['--disable-local-storage'] }) : undefined;
			try {
				await f.view(c.kind, c.height, `${flow.live.url}#${target}`, async page => {
					const entry = page.locator(`[data-reading="${target}"]`).first();
					await entry.waitFor();
					if (family === 'document') {
						for (const label of [/^What changes/, /^Limits/, /^Citations/, /^Compare revisions/, /^Sources/]) await unfold(page, label);
						await entry.getByRole('heading', { name: /Spec: UI SDK controls/ }).first().click({ clickCount: 3 });
						const selection = await page.evaluate(() => getSelection()?.toString());
						if (!selection?.includes('Spec: UI SDK controls')) throw Error('Select the Result title before testing comment removal');
						const controls = await page.getByRole('button', { name: /^(Add comment|Comment on selection|Copy feedback)$/i }).filter({ visible: true }).count();
						const theme = await page.evaluate(() => document.documentElement.classList.contains('dark') ? 'mocha' : 'latte');
						writeFileSync(join(f.out, `document-selection-${theme}.json`), JSON.stringify({ selection, commentControls: controls }, null, 2));
						if (controls) throw Error('Selecting Result text exposed a comment control');
						await page.keyboard.press('ArrowLeft');
					}
					if (family === 'background') for (const label of ['What exists today', 'What this work decides']) await entry.getByText(label, { exact: true }).waitFor();
					if (family === 'topic') await unfold(page, /^Sources/);
					if (family === 'summary') await unfold(page, /^10 decisions the agent made/);
					if (family === 'table') {
						await unfold(page, 'Filters');
						await button(page, 'Sort by Way').click();
						await page.getByRole('textbox', { name: 'Filter rows' }).fill(c.state === 'empty' ? 'no matching path' : 'r');
					}
					if (family === 'quiz') {
						if (c.state === 'host-offline') {
							await page.route(new URL('learning', flow.live.url).href, route => route.abort());
							await page.reload();
							await entry.getByText(/host is unavailable/i).waitFor();
							return;
						}
						if (c.state === 'pending') await page.context().setOffline(true);
						if (c.state !== 'empty') await entry.getByRole('radio', { name: c.state === 'wrong' ? 'Every step' : 'One skill' }).click();
						await entry.getByRole('button', { name: /Check answer: 1/ }).click();
						await entry.getByRole('textbox').fill(c.state === 'empty' ? '' : 'two');
						await entry.getByRole('button', { name: /Check answer: 2/ }).click();
						if (c.state === 'no-storage') await entry.getByText(/Browser storage is unavailable/).waitFor();
						if (c.state === 'pending') await entry.getByText(/waiting to sync/).waitFor();
					}
					if (family === 'demo') {
						if (c.state === 'open') await button(page, 'Unfold').click();
						await page.getByText('How it works', { exact: true }).click();
					}
					if (family === 'timeline') await unfold(page, /Upload with the read-only/);
					if (family === 'ledger') { await unfold(page, /cannot upload/i); await unfold(page, /cannot delete/i); }
					if (family === 'review' || family === 'cards') await unfold(page, /Fold state kept in two places/);
					if (c.kind === 'prototype' || c.kind === 'prototype-offline') await unfold(page, 'How to run it');
					if (c.kind === 'attachments') {
						await unfold(page, /the card at 880 px/i); await unfold(page, /walking through one question/i);
						await page.getByText(/trace.json/).first().waitFor();
					}
				}, { engine: alternate });
			} finally { await alternate?.close(); }
		} catch (error) { f.report(c.kind, error); }
	}
}

export async function states(f: Fixture) {
	const flow = f.open('UI SDK and OpenPencil');
	f.send(flow, topic('access', 'What agent access means'), topic('bridge', 'Agent bridge'), topic('design', 'Design baseline'));
	const refs = f.send(flow, round(now, q('current', "Should vstack's UI guide keep agent access on every new screen?", { options: [option('Only when the spec asks', 'Keeps screens simpler.', 'Screen specs must opt in.'), option('Every new screen', 'Agents can test every screen.', 'Each screen keeps one more step.', { as_today: true })] }), q('next', 'Should designs use our theme colours?')));
	const base = flow.live.url;
	const versions = new URL('versions', base).href;
	const height = 2124;
	for (const theme of themes) {
		const { page, errors } = await f.openPage(theme, height);
		const gate = Promise.withResolvers<void>();
		try {
			await page.route(base, route => route.fulfill({ path: join(f.root, 'plugin/skills/flow-page/reader/index.html'), contentType: 'text/html' }));
			await page.route(versions, async route => { await gate.promise; await route.fulfill({ status: 503, body: 'Fixture unavailable' }); });
			await page.goto(base);
			await page.getByRole('status').filter({ hasText: 'Loading the Flow' }).waitFor();
			await f.shot('loading', page, theme, { errors });
			gate.resolve();
			await page.getByRole('alert').getByText(/This Flow could not be read:.*503/).waitFor();
			await f.shot('unreadable', page, theme, { errors });
		} catch (error) { f.report(`boot/${theme}`, error); }
		finally { gate.resolve(); await page.context().close(); }
	}
	await f.view('host-stopped', height, `${base}#${refs.current}`, async page => {
		await page.route(versions, route => route.abort());
		await page.getByText(/Last seen:.*was waiting for you/).filter({ visible: true }).waitFor();
	});
	await f.view('topics', height, `${base}#topics`, page => page.getByRole('region', { name: 'Topic notes' }).getByRole('heading', { name: 'Notes · 3' }).waitFor());
	const closed = f.open('Closed design'); f.finish(closed); f.close(closed);
	await f.view('closed', height, closed.live.url, page => page.getByRole('region', { name: 'Overview' }).getByText(/^Closed on /).waitFor());
	const empty = f.open('A new Stage', 'prototype');
	await f.view('empty-stage', height, `${empty.live.url}#${empty.stage}`, page => page.getByText('This Stage has just started. Nothing is recorded yet.').waitFor());
	const blocked = f.open('Blocked design');
	const blocker = f.send(blocked, { kind: 'task', ref: 'trial', title: 'Run the real PikPak test' }, { kind: 'blocker', ref: 'waiting', text: 'Supply two PikPak tokens.', tasks: ['trial'] }).waiting;
	await f.view('blocker', height, `${blocked.live.url}#${blocker}`, page => page.getByRole('link', { name: 'Run the real PikPak test' }).waitFor());
	const retained = f.migrate('old-notes', [{ type: 'page', id: 'page', title: 'Older notes' }, { type: 'stage', id: 'grill', skill: 'grill-with-docs', state: 'in-progress', order: 1 }, { type: 'background', id: 'earlier', stage: 'grill', title: 'Early notes', summary: 'Historical notes.', sections: [{ heading: 'Notes', body: 'The rationale was recorded before ordering.' }], sources: ['Historical notes'] }]);
	f.send(retained, round(now, q('current', 'Move the reader to UI SDK now?')), pick('current'));
	await f.view('retained', height, `${retained.live.url}#${retained.stage}`, async page => {
		await unfold(page, /^Earlier in this Stage/);
		await page.getByRole('heading', { name: 'Older entries, order not recorded' }).waitFor();
	});
	const pages = await Promise.all(themes.map(theme => f.openPage(theme, height)));
	try {
		const reading = async (i: number) => pages[i]!.page.locator('[data-stage-card]').evaluate(el => ({ y: el.getBoundingClientRect().y, hash: location.hash, timeOrigin: performance.timeOrigin }));
		for (const { page } of pages) await f.go(page, `${base}#${refs.current}`);
		const before = await Promise.all(pages.map((_, i) => reading(i)));
		f.send(flow, pick(refs.current, 'B'));
		for (const [i, { page, errors }] of pages.entries()) {
			await page.getByText('Your pick: B. Every new screen', { exact: true }).filter({ visible: true }).waitFor();
			if (JSON.stringify(before[i]) !== JSON.stringify(await reading(i))) throw Error('An arriving answer moved the reading stop');
			await unfold(page, /^Later in this Stage/);
			await f.shot('answer', page, themes[i]!, { errors });
		}
	} catch (error) { f.report('answer', error); }
	finally { await Promise.all(pages.map(({ page }) => page.context().close())); }
	const response = await fetch(versions);
	if (!response.ok) throw Error(`Reader versions: HTTP ${response.status}`);
	const previous = await response.json();
	await f.view('update-waiting', height, `${base}#${refs.next}`, async page => {
		await page.evaluate(() => {
			let accepted = 0, rejected = 6 * 1024 * 1024;
			while (accepted + 1 < rejected) {
				const length = Math.floor((accepted + rejected) / 2);
				try { sessionStorage.setItem('verification-quota', 'x'.repeat(length)); accepted = length; }
				catch (error) {
					if (!(error instanceof DOMException) || error.name !== 'QuotaExceededError') throw error;
					rejected = length;
				}
			}
		});
		await page.route(versions, route => route.fulfill({ json: { ...previous, readerGeneration: 'verification-replacement' } }));
		await page.getByRole('status').filter({ hasText: 'A reader update is waiting' }).waitFor();
	});
}
