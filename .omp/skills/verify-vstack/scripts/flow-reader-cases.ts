import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';
import { button, themes, unfold, type Fixture } from './flow-reader-capture.ts';
import { option, pick, q, round, topic } from './flow-reader-stage-cases.ts';
import variants from './flow-reader-results.json';

export { stages } from './flow-reader-stage-cases.ts';
const title = 'Recommend UI SDK for web UI, design in OpenPencil, ship the ui-sdk skill';
const now = 'The saved design is ready to review.';

export async function results(f: Fixture, filter?: string) {
	const cases = variants.filter(c => !filter || filter.split(',').includes(c.kind));
	if (!cases.length) throw Error(`No Result fixture matches ${filter}`);
	f.file('handoff.mmd', 'flowchart LR\n a[OpenPencil]:::external --> b["one skill"]:::changed --> c[("approved copy")]:::store --> d["later steps"]\n');
	f.file('proto.html', '<!doctype html><meta name="color-scheme" content="light dark"><title>Card draft</title><style>body{font:14px monospace}details{margin:1em}</style><details><summary>Earlier in this Stage</summary>One earlier item</details>');
	const trace = '{"fixture":"reader","event":"opened"}\n';
	f.file('trace.json', cases.some(c => c.kind === 'attachments') ? trace.padEnd(48 * 1024) : trace);
	if (cases.some(c => c.kind === 'attachments')) {
		for (const [duration, args] of [['0.1', ['-frames:v', '1', 'card.png']], ['42', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', 'walk.mp4']]] as const) {
			const media = Bun.spawnSync(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=0x313244:s=240x72:r=10:d=${duration}`, ...args], { cwd: join(f.out, 'project'), stdout: 'pipe', stderr: 'pipe' });
			if (media.exitCode) throw Error(`ffmpeg fixture: ${media.stderr}`);
		}
	}
	for (const c of cases) {
		try {
			const flow = f.open(title, 'to-spec');
			const family = c.family ?? c.kind;
			const items = c.items;
			let writtenIn = flow;
			let target: string;
			if (c.kind === 'summary') {
				const titles = ['Move the reader to UI SDK now?', 'Style UI SDK with our own colours only?', 'Keep local edits to the interface guide?', 'Call the new source the interface guide?',
					'Should agents build from an approved OpenPencil copy or the live editor?', 'Where is the agreed design kept?', "Should vstack's UI guide keep agent access on every new screen?",
					'Should designs use our theme colours?', 'Call the saved file a Design baseline?', 'How do agents reach PikPak?'];
				const texts = ['The reader keeps its controls for now. Its move is a later spec.', 'UI SDK uses our own colours only.', 'vstack keeps its local edits to the guide.', 'The new source is called the interface guide.',
					'Later steps build from the approved copy of the design.', 'The agreed design is the saved file, kept in PikPak.', 'Every new screen built with the UI guide gets agent access.',
					'Designs use our theme colours.', 'The saved file is called a Design baseline.', 'Agents reach PikPak with the official tool.'];
				const fixtures = titles.map((title, i) => q(`summary-choice-${i + 1}`, title, i === 6 ? { options: [option('Only when the spec asks', 'Screens stay simpler.', 'Specs must opt in.'), option('every new screen', 'Agents can test every screen.', 'Each screen keeps one more step.', { as_today: true })] } : {}));
				const refs = f.send(flow, round(now, ...fixtures), ...fixtures.map((item, i) => i === 5
					? { kind: 'answer', question: item.ref, response: { status: 'answered', text: 'Only PikPak.' }, reading: { outcome: 'resolved', decision: 'PikPak', basis: 'You named only PikPak.', maps_to: 'B' } }
					: pick(item.ref, i === 6 ? 'B' : 'A')));
				const order = [0, 4, 5, 6, 1, 2, 3, 7, 8, 9];
				const decisions = order.map(i => ({ question: refs[fixtures[i]!.ref]!, text: texts[i]! }));
				const storage = refs[fixtures[5]!.ref];
				const original = f.send(flow, { kind: 'close', ref: 'old-summary', decisions: decisions.map(item => item.question === storage
					? { ...item, text: 'The agreed design is kept in Git.' } : item) });
				f.finish(flow);
				writtenIn = f.stage(flow, 'implement', '--parent', flow.stage);
				target = f.send(writtenIn,
					...fixtures.map((_, i) => ({ kind: 'assumed', decision: `Apply the settled setting for item ${i + 1}`, pick: `Use setting ${i + 1}.`, why: 'The saved design names it.' })),
					{ kind: 'close', ref: 'example', decisions, extra: ['Corrects the earlier summary, which said Q6 kept the design in Git.'] },
					...decisions.map(({ question }) => ({ kind: 'corrects', target: `${original['old-summary']}/${question}`, replacement: `example/${question}`,
						reason: question === storage ? 'The answer names PikPak.' : 'The replacement Summary keeps this decision unchanged.' }))).example;
			} else {
				const item = items.at(-1)!;
				const last = family === 'metrics' ? { ...item, canonical: { file: 'trace.json' } } : item;
				const revision = family === 'document' || family === 'table' || family === 'metrics';
				const sections = family === 'document' && 'sections' in last ? last.sections as { heading: string; blocks: object[] }[] : undefined;
				const published = f.send(flow, ...items.slice(0, -1), sections ? {
					...last, limitations: undefined, sections: sections.map(section => ({
						...section, blocks: section.blocks.map(block => 'prose' in block
							? { prose: 'New web work uses UI SDK controls. A design is agreed as images. Building starts after approval [@adr].' } : block),
					})),
				} : last);
				target = published.example;
				if (revision) f.send(flow, {
					...last, ref: 'revision', revises: target,
					...(family === 'document' ? { attachments: [published.drawing] } : {}),
				});
				if (family === 'document' || family === 'topic' || family === 'table' || family === 'code') {
					const lastQuestion = family === 'table' ? 10 : family === 'code' ? 2 : 7;
					const decisions = [
						'Move the reader to UI SDK now?', 'Style UI SDK with our own colours only?',
						'Keep local edits to the interface guide?', 'Call the new source the interface guide?',
						'Should agents build from an approved OpenPencil copy or the live editor?', 'Where is the agreed design kept?',
						"Should vstack's UI guide keep agent access on every new screen?", 'Should designs use our theme colours?',
						'Call the saved file a Design baseline?', 'How do agents reach PikPak?',
					];
					const questions = decisions.slice(0, lastQuestion).map((title, i) => q(`decision-${i + 1}`, title, {
						...(family === 'document' && i >= 4 ? { results: [target] } : {}),
						...(family === 'topic' && i === 6 ? { topics: [target] } : {}),
						...(family === 'code' && i === 1 ? { results: [`${target}/e1`, `${target}/e2`] } : {}),
						...(family === 'table' && i === 9 ? { results: [`${target}/e1`, `${target}/e2`] } : {}),
					}));
					f.send(flow, round(now, ...questions), ...questions.map(item => pick(item.ref)));
				}
			}
			f.finish(writtenIn);
			const alternate = c.state === 'no-storage' ? await chromium.launch({ headless: true, args: ['--disable-local-storage'] }) : undefined;
			const final = async (page: Page) => {
				const entry = page.locator(`[data-reading="${target}"]:visible`);
				await entry.waitFor();
				const fold = (name: string | RegExp) => entry.getByRole('button', { name, exact: typeof name === 'string' }).and(entry.locator('[aria-expanded=true]')).waitFor();
				if (family === 'document') {
					for (const label of [/^What changes/, /^Steps/, /^Limits/, /^Citations/, /^Compare revisions/, /^Sources/]) await fold(label);
					const changes = entry.getByRole('region', { name: /^Changes to Spec/ });
					await changes.getByText(/A design is agreed as images\./).waitFor();
					await changes.getByText(/A design is agreed as one saved file\./).waitFor();
					await changes.getByText('(previously empty)', { exact: true }).waitFor();
					if (await page.evaluate(() => !!getSelection()?.toString())) throw Error('Document text is still selected');
				} else if (family === 'table') {
					await fold('Filters');
					await entry.getByRole('status').getByText(c.state === 'empty' ? '0 of 4 rows' : '3 of 4 rows', { exact: true }).waitFor();
				} else if (family === 'comparison') {
					await entry.getByText(c.state === 'tie' ? 'tie' : c.state === 'inconclusive' ? 'inconclusive' : /^chosen:$/, { exact: true }).first().waitFor();
					if (!c.state) await fold(/^Evidence for the official tool/);
				} else if (family === 'metrics') {
					await entry.getByRole('heading', { name: new RegExp(`reported ${c.state === 'no-difference' ? 'no measurable difference' : c.state ?? 'worse'}`) }).waitFor();
					await entry.getByRole('button', { name: 'Sources · 1', exact: true }).waitFor();
				} else if (family === 'quiz') {
					const outcome = c.state === 'host-offline' ? /host is unavailable/i : c.state === 'no-storage' ? /Browser storage is unavailable/ :
						c.state === 'pending' ? /waiting to sync/ : c.state === 'empty' ? /^enter an answer$/ : c.state === 'wrong' ? /^not yet$/ : /^correct$/;
					await entry.getByText(outcome).waitFor();
				} else if (family === 'demo') {
					await entry.getByText(c.state === 'open' ? 'Open' : 'Folded', { exact: true }).first().waitFor();
					await fold('How it works');
					await entry.getByText(/when Has content is yes/).waitFor();
				} else if (family === 'topic') await fold(/^Sources/);
				else if (family === 'summary') {
					await entry.getByRole('button', { name: /^10 decisions the agent made/ }).and(entry.locator('[aria-expanded=false]')).waitFor();
					await entry.getByText('Corrects the earlier summary, which said Q6 kept the design in Git.', { exact: true }).waitFor();
				}
				else if (family === 'timeline') await fold(/Upload with the read-only/);
				else if (family === 'ledger') { await fold(/cannot upload/i); await fold(/cannot delete/i); }
				else if (family === 'review' || family === 'cards') await fold(/Fold state kept in two places/);
				else if (family.startsWith('prototype')) {
					await fold('How to run it');
					await entry.getByText('cd .scratch/card-draft && bun run dev', { exact: true }).waitFor();
				} else if (family === 'attachments') {
					await fold(/the card at 880 px/i); await fold(/walking through one question/i);
					await entry.getByRole('link', { name: 'Download', exact: true }).waitFor();
					await entry.getByText('0:42', { exact: true }).waitFor();
				}
			};
			try {
				await f.view(c.kind, c.height, `${flow.live.url}#${target}`, async page => {
					const entry = page.locator(`[data-reading="${target}"]`).first();
					await entry.waitFor();
					if (family === 'document') {
						for (const label of [/^What changes/, /^Steps/, /^Limits/, /^Citations/, /^Compare revisions/, /^Sources/]) await unfold(page, label);
						await entry.getByRole('heading', { name: /Spec: UI SDK controls/ }).first().click({ clickCount: 3 });
						const selection = await page.evaluate(() => getSelection()?.toString());
						if (!selection?.includes('Spec: UI SDK controls')) throw Error('Select the Result title before testing comment removal');
						const controls = await page.getByRole('button', { name: /^(Add comment|Comment on selection|Copy feedback)$/i }).filter({ visible: true }).count();
						const theme = await page.evaluate(() => document.documentElement.classList.contains('dark') ? 'mocha' : 'latte');
						writeFileSync(join(f.out, `document-selection-${theme}.json`), JSON.stringify({ selection, commentControls: controls }, null, 2));
						if (controls) throw Error('Selecting Result text exposed a comment control');
						await entry.getByRole('heading', { name: /Spec: UI SDK controls/ }).first().click();
					}
					if (family === 'background') for (const label of ['What exists today', 'What this work decides']) await entry.getByText(label, { exact: true }).waitFor();
					if (family === 'topic') await unfold(page, /^Sources/);
					if (family === 'summary') await entry.getByRole('heading', { name: '10 questions decided in this Stage' }).waitFor();
					if (family === 'table') {
						await unfold(page, 'Filters');
						await button(page, 'Sort by Way').click();
						await page.getByRole('textbox', { name: 'Filter rows' }).fill(c.state === 'empty' ? 'no matching path' : 'r');
						await entry.getByRole('heading', { name: 'Ways to reach PikPak', exact: true }).click();
					}
					if (family === 'comparison' && !c.state) await unfold(page, /^Evidence for the official tool/);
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
						await page.mouse.move(0, 0);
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
					await entry.evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
				}, { engine: alternate, check: final, keepScroll: true });
			} finally { await alternate?.close(); }
		} catch (error) { f.report(c.kind, error); }
	}
}

export async function states(f: Fixture) {
	const flow = f.open('UI SDK and OpenPencil');
	const status = 'UI SDK for controls and OpenPencil for design are settled.';
	const topics = f.send(flow, topic('access', 'What agent access means'), topic('bridge', 'Agent bridge'), topic('design', 'Design baseline'));
	const earlier = ['Move the reader to UI SDK now?', 'Style UI SDK with our own colours only?', 'Keep local edits to the interface guide?', 'Call the new source the interface guide?', 'Should agents build from an approved OpenPencil copy or the live editor?', 'Where is the agreed design kept?']
		.map((title, i) => q(`earlier-${i + 1}`, title, i === 5 ? { topics: [topics.design] } : {}));
	const refs = f.send(flow, round(status, ...earlier,
		q('current', "Should vstack's UI guide keep agent access on every new screen?", {
			description: "In a checkout test, an agent could fill in the address and press Pay. Today vstack's guide, like UI SDK's own, requires agent access and a test on every new screen.",
			options: [option('Only when the spec asks', 'Keeps screens simpler.', 'Screen specs must opt in.'), option('Every new screen', 'Agents can test every screen.', 'Each screen keeps one more step.', { as_today: true })], topics: [topics.access, topics.bridge],
		}), q('next', 'Should designs use our theme colours?')), ...earlier.map(item => pick(item.ref)));
	const base = flow.live.url;
	const versions = new URL('versions', base).href;
	const height = 2124;
	const boot = (label: string) => async (page: Page) => {
		const bar = page.getByRole('navigation', { name: 'Flow navigation' });
		await bar.getByRole('link', { name: 'All tasks', exact: true }).waitFor();
		await bar.getByText(label, { exact: true }).waitFor();
	};
	for (const theme of themes) {
		const { page, errors } = await f.openPage(theme, height);
		const gate = Promise.withResolvers<void>();
		try {
			await page.route(base, route => route.fulfill({ path: join(f.root, 'plugin/skills/flow-page/reader/index.html'), contentType: 'text/html' }));
			await page.route(versions, async route => { await gate.promise; await route.fulfill({ status: 503, body: 'Fixture unavailable' }); });
			await page.goto(base);
			await page.getByRole('status').filter({ hasText: 'Loading the Flow' }).waitFor();
			await f.shot('loading', page, theme, { errors, check: boot('loading') });
			gate.resolve();
			await page.getByRole('alert').getByText(/This Flow could not be read:.*503/).waitFor();
			await f.shot('unreadable', page, theme, { errors, check: boot('cannot be read') });
		} catch (error) { f.report(`boot/${theme}`, error); }
		finally { gate.resolve(); await page.context().close(); }
	}
	await f.view('host-stopped', height, `${base}#${refs.current}`, async page => {
		await page.route(versions, route => route.abort());
		await page.getByText(/Last seen:.*was waiting for you/).filter({ visible: true }).waitFor();
		await page.getByRole('navigation', { name: 'Flow navigation' }).getByText('host stopped answering', { exact: true }).waitFor();
	});
	const pages = await Promise.all(themes.flatMap(theme => (['next', 'pill', 'n'] as const).map(async action => ({
		...await f.openPage(theme, height), theme, action,
	}))));
	try {
		const reading = async (i: number) => pages[i]!.page.locator('[data-stage-card]').evaluate(el => ({ y: el.getBoundingClientRect().y, hash: location.hash, timeOrigin: performance.timeOrigin }));
		for (const { page } of pages) await f.go(page, `${base}#${refs.current}`);
		const before = await Promise.all(pages.map((_, i) => reading(i)));
		f.send(flow, pick(refs.current, 'B'));
		for (const [i, { page, errors, theme, action }] of pages.entries()) {
			await page.getByText('You: Every new screen', { exact: true }).filter({ visible: true }).waitFor();
			if (JSON.stringify(before[i]) !== JSON.stringify(await reading(i))) throw Error('An arriving answer moved the reading stop');
			await unfold(page, /^Later in this Stage/);
			if (action === 'next') await f.shot('answer', page, theme, { errors, check: async page => {
				const card = page.locator(`[data-stage-card][data-reading="${refs.current}"]`);
				await card.getByText('You: Every new screen', { exact: true }).waitFor();
				await card.getByText('just now', { exact: true }).waitFor();
				await page.getByRole('navigation', { name: 'Flow navigation' }).getByText('your answer just arrived', { exact: true }).waitFor();
				await page.getByRole('navigation', { name: 'Flow navigation' }).getByRole('button', { name: 'Needs you · 1 of 1', exact: true }).waitFor();
				await page.getByRole('button', { name: /^Q8 Should designs use our theme colours/ }).waitFor();
			} });
			if (action === 'next') await page.getByLabel('Catch-up').filter({ visible: true }).getByRole('link', { name: /Should designs use our theme colours/ }).click();
			else if (action === 'pill') await button(page, 'Needs you · 1 of 1').click();
			else await page.keyboard.press('n');
			await page.waitForURL(url => url.hash === `#${refs.next}`);
			await f.shot(`answer-${action}`, page, theme, { errors, check: async () => {
				await page.locator(`[data-stage-card][data-reading="${refs.next}"]`).getByRole('heading', { name: 'Should designs use our theme colours?', exact: true }).waitFor();
			} });
		}
	} catch (error) { f.report('answer', error); }
	finally { await Promise.all(pages.map(({ page }) => page.context().close())); }
	f.send(flow, round(status, q('ninth', 'Call the saved file a Design baseline?', { topics: [topics.design] })), pick('ninth'));
	await f.view('topics', height, `${base}#topics`, async page => {
		const notes = page.getByRole('region', { name: 'Topic notes' });
		await notes.getByRole('heading', { name: 'Notes · 3' }).waitFor();
		for (const name of ['What agent access means asked in Q7', 'Agent bridge asked in Q7', 'Design baseline asked in Q6, Q9']) {
			await notes.getByRole('button', { name, exact: true }).waitFor();
		}
	});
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
	f.newProject('quiet-states');
	const closed = f.open('Closed design'); f.finish(closed); f.close(closed);
	await f.view('closed', height, closed.live.url, page => page.getByRole('region', { name: 'Overview' }).getByText(/^Closed on /).waitFor());
	const empty = f.open('A new Stage', 'prototype');
	await f.view('empty-stage', height, `${empty.live.url}#${empty.stage}`, page => page.getByText('This Stage has just started. Nothing is recorded yet.').waitFor());
	const blocked = f.open('Blocked design');
	const blockerNow = 'The spec is written and cut into five tickets. Three are built.';
	const blocker = f.send(blocked, round(blockerNow, q('plan', 'Keep the test plan?')), pick('plan'),
		{ kind: 'task', ref: 'trial', title: 'Run the real PikPak test' },
		{ kind: 'blocker', ref: 'waiting', text: 'supply two PikPak tokens: one that can only read, one that can also write. Create the tokens, then tell the agent in the terminal.', tasks: ['trial'] }).waiting;
	const openedBlocker = async (page: Page) => {
		await page.locator(`[id="${blocker}"][aria-expanded="true"]`).waitFor();
		await page.getByRole('link', { name: 'Run the real PikPak test' }).waitFor();
		await page.getByRole('region', { name: 'Overview', exact: true }).getByText(blockerNow, { exact: true }).waitFor();
	};
	await f.view('blocker', height, blocked.live.url, async page => {
		await page.getByText(/^First visit in this browser/).waitFor();
		await page.reload();
		await page.getByText(/^First visit in this browser/).waitFor({ state: 'hidden' });
		await button(page, /^Run the real PikPak test.*blocked/).click();
		await openedBlocker(page);
	}, { check: openedBlocker });
	const retained = f.migrate('old-notes', [{ type: 'page', id: 'page', title: 'Older notes' }, { type: 'stage', id: 'grill', skill: 'grill-with-docs', state: 'in-progress', order: 1 }, { type: 'background', id: 'earlier', stage: 'grill', title: 'Early notes', summary: 'Historical notes.', sections: [{ heading: 'Notes', body: 'The rationale was recorded before ordering.' }], sources: ['Historical notes'] }]);
	f.send(retained, round(now, q('current', 'Move the reader to UI SDK now?')), pick('current'));
	// The frame draws the boundary rows at the Stage's own column, outside any Earlier fold: a finished Stage.
	f.finish(retained);
	await f.view('retained', height, `${retained.live.url}#${retained.stage}`, async page => {
		await page.getByRole('heading', { name: 'Older entries, order not recorded' }).waitFor();
		await page.getByRole('heading', { name: 'In order of publication' }).waitFor();
	});
}
