import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from 'playwright-core';
import { button, themes, unfold, type Fixture, type Receipt } from './flow-reader-capture.ts';

import { editStoredFlow, storedActivity } from '../../../../tests/support/flow-store.ts';
const title = 'UI SDK and OpenPencil';
const now = 'UI SDK for controls and OpenPencil for design are settled.';
const agentTitle = "Should vstack's UI guide keep agent access on every new screen?";
const handoff = 'Should agents build from an approved OpenPencil copy or the live editor?';
const themeTitle = 'Should designs use our theme colours?';
const background = { kind: 'background', ref: 'background', title: 'Three linked changes to how vstack builds web UI', summary: 'Three changes were discussed.', sections: [{ heading: 'Today', body: 'The reader uses older controls.' }], sources: ['Project UI guide'] };
export const topic = (ref: string, title: string) => ({ kind: 'topic', ref, title, summary: 'How users and agents read the page.', body: 'The reader uses the approved design.', sources: ['Local reader review'] });
export const doc = (ref: string, title: string, prose = 'The saved design records what changes.') => ({ kind: 'result', shape: 'document', ref, title, sections: [{ heading: 'Notes', blocks: [{ prose }] }] });
export const option = (label: string, gain: string, cost: string, extra: object = {}) => ({ label, does: label, gains: [gain], costs: [cost], ...extra });
export const q = (ref: string, title: string, extra: { brief?: object; options?: object[]; [key: string]: unknown } = {}) => {
	const name = title.replace(/\?$/, '');
	const { brief, options = [
		option(`Keep the current plan for ${name}`, `Keep the existing scope for ${name}.`, `Defer the change for ${name}.`, { as_today: true }),
		option(`Use the new plan for ${name}`, `Make progress on ${name}.`, `Verify the change for ${name}.`),
	], ...rest } = extra;
	return { ref, title, options, description: `The choice concerns ${name}.`, needs: [{ kind: 'prose', need: `Compare the outcomes for ${name}.` }], ...rest,
		brief: { ask_reason: 'explicit-decision-required', evidence_checked: `I compared the routes for ${name}.`, unblocks: `I finish work on ${name}.`, undo: `Revisit the choice about ${name} later.`,
			...(options.some(o => 'as_today' in o) ? {} : { no_as_today: `Neither option is in place for ${name}.` }),
			...(options.some(o => 'recommended' in o) ? {} : { no_recommendation: ref === 'no-recommendation' ? 'Both work. It is your taste.' : `Both work for ${name}.` }), ...brief } };
};
export const round = (now: string, ...questions: object[]) => ({ kind: 'round', now, questions });
export const pick = (question: string, k = 'A', text?: string) => ({ kind: 'answer', question, response: { status: 'answered', picks: [k], ...(text ? { text } : {}) } });
const words = (question: string, text: string, reading: object) => ({ kind: 'answer', question, response: { status: 'answered', text }, reading });
const nonAnswer = (question: string, status: string) => ({ kind: 'answer', question, response: { status, ...(status === 'headless' ? { picks: ['A'] } : {}) } });
const assumed = (n: number) => ({ kind: 'assumed', ref: `agent-decision-${n}`, decision: ['Compare two design tools on the same screen', 'Screens get agent access only when asked', 'Call the new source the UI SDK guide'][n - 1] ?? `Keep recorded approach ${n}`, pick: `Use recorded approach ${n}.`, why: `It keeps the work within the agreed scope for example ${n}.` });
const url = (f: Receipt, hash = '') => `${f.live.url}${hash ? `#${hash}` : ''}`;
const numbered = ['Move the reader to UI SDK now?', 'Style UI SDK with our own colours only?', 'Keep local edits to the interface guide?', 'Call the new source the interface guide?', handoff, 'Where is the agreed design kept?', agentTitle, themeTitle, 'Call the saved file a Design baseline?', 'How do agents reach PikPak?'];
const history = (count: number) => numbered.slice(0, count).map((title, i) => q(`history-${i + 1}`, title));
const historical = (count: number, label = title, finished = false, lastTitle?: string) => [
	{ type: 'page', id: 'page', title: label }, { type: 'stage', id: 'grill', skill: 'grill-with-docs', state: finished ? 'finished' : 'in-progress', order: 1 },
	{ type: 'round', id: 'old-round', stage: 'grill', time: new Date(Date.now() - 12 * 60_000).toISOString(), session: 1, round: 1 },
	...history(count).map((item, i) => ({ type: 'question', id: `old-${i + 1}`, round: 'old-round', q: i + 1, title: i + 1 === count && lastTitle ? lastTitle : item.title, description: item.description, options: item.options.map((o, j) => ({ ...o, label: `${String.fromCharCode(65 + j)}. ${(o as { label: string }).label}` })) })),
	...Array.from({length: count - Number(!!lastTitle)}, (_, i) => ({ type: 'answer', question: `old-${i + 1}`, picks: ['A'] })),
];
const graph = (f: Fixture, ref: string, caption: string, code: string) => {
	const path = `${ref}.mmd`;
	f.file(path, code);
	return { kind: 'attachment', type: 'mermaid', ref, caption, path, origin: 'Written for this question' };
};
const visual = (ref: string, extra?: string) => ({ figures: [{ attachment: ref, kind: 'option-diagram' }, ...(extra ? [{ attachment: extra, kind: 'context-diagram' }] : [])], needs: [{ kind: 'option-diagram', need: 'See how A and B differ.' }, ...(extra ? [{ kind: 'context-diagram', need: 'See how the bridge works.' }] : [])] });
const access = [option('Only when the spec asks', 'Screens stay simpler. A spec opts in when a product wants agents.', 'Agents cannot use a screen until its spec asks.', { recommended: 'Letting agents run an app is a product choice. Each app should make it.' }), option('Every new screen', 'Agents can test and operate every screen built with this guide.', 'Each screen keeps one more setup step and one more test.', { as_today: true })];
const accessLead = "In a checkout test, an agent could fill in the address and press Pay. Today vstack's guide, like UI SDK's own, requires agent access and a test on every new screen.";
async function seedAccess(f: Fixture, moreHistory: object[] = []) {
	const records = historical(7, title, false, agentTitle).filter(record =>
		!('id' in record && ['old-3', 'old-4'].includes(record.id!)) &&
		!('question' in record && ['old-3', 'old-4'].includes(record.question!)));
	const established = f.migrate('agent-access', [...records, ...moreHistory]);
	const reply = f.send(established, background, ...[1, 2, 3].map(assumed), words('old-7', 'What does that mean?', { outcome: 'question', unresolved: 'Explain the agent bridge.' }), doc('reply', 'Reply · what agent access means')).reply;
	const caption = 'When a new screen gets agent access under A and under B';
	const r = f.send(established,
		graph(f, 'access', caption, 'flowchart LR\n n["A new screen"] -->|A| s{"Its spec asks?"}\n n -->|B| t["Agent access and its test"]\n s -->|yes| t\n s -->|no| x["No agent access"]\n class t changed\n'),
		graph(f, 'bridge', 'How an agent reaches a screen', 'flowchart LR\n a["AI agent"] --> b["UI SDK bridge"] --> s[Screen]\n y([You]) --> s\n'),
		round(now, q('current', agentTitle, { description: accessLead, options: access, again: 'old-7', results: [reply], ...visual('access', 'bridge'),
			today: [{ text: 'Both example apps include the agent step.', source: 'UI SDK guide' }], terms: [{ term: 'Agent bridge', text: 'The part of UI SDK that lets an agent act on a screen.' }],
			brief: { asked_again_because: 'The first time you asked what it means. The reply is under Sources.', unblocks: 'I finish the skill text', undo: 'Easy to change later' } }), q('next', themeTitle)));
	return { established, r, caption };
}

async function questions(f: Fixture) {
	const { established, r, caption } = await seedAccess(f);
	const current = url(established, r.current);
	const visibleFigure = (page: Page) => page.getByRole('img', { name: caption }).locator('svg').waitFor();
	await f.view('reask', 1100, current, visibleFigure);
	await f.view('folds', 1221, current, async page => {
		await visibleFigure(page);
		for (const name of ['Details', /^Why I am asking you/, /^Sources/]) await unfold(page, name);
	});
	await f.view('earlier-later', 1540, current, async page => {
		await visibleFigure(page);
		const box = () => page.locator('[data-stage-card]').evaluate(el => el.getBoundingClientRect().top);
		const before = await box();
		await unfold(page, /^Earlier in this Stage/);
		if (Math.abs(await box() - before) > 1) throw Error('Opening Earlier moved the card on screen');
		await unfold(page, /^3 decisions the agent made/); await unfold(page, /^Later in this Stage/);
	});
	const zoom = f.open(title);
	const zoomCaption = 'How the design reaches later steps under A and under B';
	const zoomDescription = 'Follow either route from the live design to later steps.';
	const zoomQuestion = f.send(zoom, { ...graph(f, 'design-route', zoomCaption, 'flowchart LR\n p[OpenPencil] -->|A| u["one skill"] --> c[("approved copy")] --> l["later steps"]\n p -->|B| l\n class p external\n class u changed\n class c store\n'), description: zoomDescription },
		round(now, q('zoom', 'How should agents read the agreed design?', visual('design-route')))).zoom;
	await f.view('enlarged', 720, url(zoom, zoomQuestion), async page => {
		await page.getByRole('img', { name: zoomCaption }).locator('svg').waitFor();
		const enlarge = button(page, `Enlarge figure: ${zoomCaption}`);
		await enlarge.press('Enter');
		const dialog = page.getByRole('dialog', { name: zoomCaption });
		const fit = dialog.getByRole('button', { name: 'Fit', exact: true });
		const larger = dialog.getByRole('button', { name: '150%', exact: true });
		await dialog.getByText(zoomDescription, { exact: true }).waitFor();
		await larger.click();
		if (await larger.getAttribute('aria-pressed') !== 'true') throw Error('Figure zoom did not change');
		await fit.click();
		if (await fit.getAttribute('aria-pressed') !== 'true') throw Error('Fit did not restore figure scale');
		await page.keyboard.press('Escape');
		await dialog.waitFor({ state: 'hidden' });
		if (!(await enlarge.evaluate(el => document.activeElement === el))) throw Error('Escape did not return figure focus');
		await enlarge.click();
		await dialog.getByRole('button', { name: 'Source', exact: true }).click();
		await dialog.getByText('Written for this question', { exact: true }).waitFor();
	});
	const answering = await Promise.all(themes.map(theme => f.openPage(theme, 1100)));
	try {
		for (const { page } of answering) { await f.go(page, current); await visibleFigure(page); }
		f.send(established, pick(r.current, 'B'), pick(r.next), doc('final', 'Architecture brief'), { kind: 'stage', state: 'finished' });
		for (const [i, { page, errors }] of answering.entries()) {
			await page.locator(`[data-stage-card][data-reading="${r.current}"]`).getByText('your pick', { exact: true }).waitFor();
			await f.shot('answered', page, themes[i]!, { errors });
		}
	} catch (error) { f.report('answered', error); }
	finally { await Promise.all(answering.map(({ page }) => page.context().close())); }

	const complex = f.open('ovnfs integration');
	const cNow = 'Three designs were compared. All three keep the three long jobs in vstack.';
	f.send(complex, round(cNow, ...history(2)), pick('history-1'), pick('history-2'), ...Array.from({length: 7}, (_, i) => doc(`analysis-${i}`, `Working copy evidence ${i + 1}`)));
	const c = f.send(complex, graph(f, 'copies', 'Who makes the working copies under A and under B', 'flowchart LR\n s["4 short jobs"] -->|A| o[omp]\n s -->|B| v["vstack helper"]\n l["3 long jobs"] --> v\n v --> c["copy tool"]\n'), round(cNow, q('complex', 'Move four copy-making jobs from vstack to omp now, for about four tickets?', {
		description: 'Agents work in their own copy of the project so they do not disturb you. Today vstack makes every copy itself, for seven kinds of job. When the copy tool changes, all seven need fixing.',
		options: [option('Move four jobs to omp', 'Only the three long jobs still need fixing.', 'Four jobs change route.', { recommended: 'Fewest repairs. Three jobs stay where they are.' }), option('Keep all seven in vstack', 'Nothing moves. One small cleanup.', 'All seven still need fixes.', { as_today: true })],
		bigger: true, ...visual('copies'), today: Array.from({ length: 6 }, (_, i) => ({ text: `Working copy evidence ${i + 1}.`, source: `Review ${i + 1}` })), brief: { unblocks: 'I write the spec', undo: 'Some work to undo: one job at a time' } })));
	await f.view('complex', 1100, url(complex, c.complex), page => page.getByRole('img', { name: 'Who makes the working copies under A and under B' }).locator('svg').waitFor());
	const three = f.open(title);
	const t = f.send(three, doc('changes', 'Seven controls'), doc('places', 'Nine places'), round('The reader still uses seven older controls.', q('three', "Move the reader's controls to UI SDK as part of this work?", {
		description: 'vstack would recommend UI SDK for new pages. The reader itself still uses its seven older controls, in nine places.',
		options: [
			option('Yes, in this work', 'The reader follows the same recommendation as every other page.', 'Seven controls and nine places to rewrite and check in the browser.', { recommended: 'The move is small, and one stack is simpler than two.' }),
			option('No, keep the old controls', 'Only the recommendation text changes.', 'The reader and the recommendation disagree, with no move planned.', { as_today: true }),
			option('Move after UI SDK leaves beta', 'This work stays small. The move gets its own spec later.', 'The reader and the recommendation disagree until then, with no date.'),
		],
		brief: { undo: 'Easy to change later', unblocks: 'I ask about styling' },
		today: [{ text: 'The reader uses seven controls.', source: 'Seven controls' }, { text: 'The controls appear in nine places.', source: 'Nine places' }],
	}), ...history(3)));
	await f.view('three-choices', 1100, url(three, t.three), page => page.getByRole('heading', { name: "Move the reader's controls to UI SDK as part of this work?" }).waitFor());
	const old = f.open(title);
	f.send(old, round(now, ...history(4)), ...[1, 2, 3, 4].map(n => pick(`history-${n}`)), ...Array.from({length: 4}, (_, i) => doc(`comparison-${i}`, `Design evidence ${i + 1}`)));
	const o = f.send(old, graph(f, 'design', 'How the design reaches later steps under A and under B', 'flowchart LR\n p[OpenPencil] -->|A| u["one skill"] --> c[("approved copy")] --> l["later steps"]\n p -->|B| l\n'), round('Neither handoff exists yet. All three designs recommend the approved copy.', q('old-open', handoff, { description: 'Agents will build from your OpenPencil designs. Either one skill saves the version you approved and later steps use that copy, or each step opens the live editor itself.', options: [option('Approved copy', 'Later steps use the saved copy. You can close the editor.', 'Each change must name its design.', { recommended: 'All three designs chose it: later steps work with the editor closed.' }), option('Live editor', 'Each step opens the design itself.', 'The editor must stay open for checks.')], bigger: true, ...visual('design') }), q('six', numbered[5]!), q('seven', agentTitle), q('no-recommendation', themeTitle, { description: 'OpenPencil has its own colours. Our pages use Catppuccin.', options: [option('Our theme', 'A design looks like the finished page.', 'Set up our colours once.'), option("The tool's own colours", 'Nothing to set up.', 'Designs and pages look different.', { as_today: true })] })));
	await f.view('old-open', 1100, url(old, o['old-open']), page => page.getByRole('img', { name: 'How the design reaches later steps under A and under B' }).locator('svg').waitFor());
	await f.view('no-recommendation', 1072, url(old, o['no-recommendation']), page => page.getByText('Both work. It is your taste.', { exact: false }).waitFor());
}

async function historyCases(f: Fixture) {
	const old = f.migrate('finished-stage', [...historical(10, title, true), { type: 'close', id: 'retained-summary', stage: 'grill', session: 1, decisions: numbered.map((text, i) => ({ question: `old-${i + 1}`, text })) }]);
	await f.view('finished', 1100, url(old, old.stage), page => unfold(page, /^Earlier in this Stage/));
	const legacyTitle = 'Build the OpenPencil integration as Shape C: Utility skills plus a spec-carried design handoff?';
	const long = f.migrate('long-title', historical(5, title, false, legacyTitle));
	await f.view('long-title', 1072, url(long, 'old-5'), page => page.getByRole('heading', { name: legacyTitle }).waitFor());
	await f.view('focus', 1072, url(long, 'old-5'), async page => {
		await unfold(page, /^Earlier in this Stage/);
		const row = page.locator('#old-2-fold-toggle');
		const before = await row.boundingBox();
		await row.focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
		const focus = await row.evaluate(el => ({ active: el.matches(':focus-visible'), width: getComputedStyle(el).outlineWidth }));
		if (!focus.active || focus.width !== '2px' || (await row.boundingBox())?.height !== before?.height) throw Error('Keyboard focus missing or changed the row height');
	});
	await f.view('current', 1072, url(long, 'old-5'), async page => {
		await unfold(page, /^Earlier in this Stage/);
		const current = page.locator('.question-history [aria-current="location"]');
		for (const key of ['k', 'j']) {
			for (let i = 0; i < 16 && !(await current.count()); i++) await page.keyboard.press(key);
			if (await current.count()) break;
		}
		await current.waitFor();
	}, { keepScroll: true });

	const a = f.open(title);
	const examples = ['pick', 'reading', 'ambiguous', 'words', 'asked-again', 'cancelled', 'timed-out', 'empty', 'headless', 'reopened'];
	const ids = f.send(a, assumed(2), round(now, ...examples.map((name, i) => q(name, numbered[i]!, name === 'reopened' ? { reopens: 'agent-decision-2' } : {}))));
	f.send(a, pick(ids.pick, 'B', 'keep the font'), words(ids.reading, 'i believe we use pikpak to save as the openPencil skill said', { outcome: 'resolved', decision: 'Keep the agreed design in PikPak.', basis: 'You named PikPak and no other place.', maps_to: 'A' }),
		words(ids.ambiguous, "you need to understand my setup first, the width won't be much", { outcome: 'ambiguous', unresolved: 'Draw the same decision for an 880 px pane.' }),
		words(ids.words, 'What does that mean?', { outcome: 'question', unresolved: 'Explain the bridge first.' }),
		words(ids['asked-again'], 'can we store it somewhere else, like R2 or PikPak?', { outcome: 'question', unresolved: 'Check other places.' }),
		...['cancelled', 'timed-out', 'empty', 'headless'].map(state => nonAnswer(ids[state], state)), pick(ids.reopened),
		round(now, q('next-attempt', numbered[4]!, { again: ids['asked-again'], brief: { asked_again_because: 'The earlier question asked about other places.' } })));
	const next = f.send(a, round(now, q('next', 'What should the reader inspect next?'))).next;
	const openedRow = async (page: Page, id: string) => {
		await unfold(page, /^Earlier in this Stage/);
		await page.locator(`#${id}-fold-toggle`).click();
	};
	for (const name of examples) await f.view(name, 1132, url(a, next), page => openedRow(page, ids[name]));
	const retired = f.open('A retired question'), retiredQ = f.send(retired, round(now, q('retired', 'Name the design skill after the editor?'))).retired;
	f.send(retired, { kind: 'stage', state: 'finished', retire: [{ question: retiredQ, reason: 'The skill was dropped from this work.' }] });
	await f.view('retired', 1132, url(retired, retired.stage), page => openedRow(page, retiredQ));
	const correction = f.open(title);
	const prev = f.send(correction, round(now, q('old-reading', 'Call the agreed design a Design baseline?')), doc('old', 'Reply: where design files can live', 'The agreed design lives in Git.'));
	f.send(correction, words(prev['old-reading'], 'Do we need a distinct name?', { outcome: 'resolved', decision: 'Yes, use Design baseline.', basis: 'The agent interpreted the words as assent.' }), { kind: 'stage', state: 'finished' });
	const author = f.stage(correction, 'implement');
	const later = f.send(author, doc('new', 'Reply: where design files can live', 'The agreed design is one saved file, kept in PikPak.'), { kind: 'corrects', target: prev.old, replacement: 'new', reason: 'The user named PikPak.' },
		{ kind: 'reading', ref: 'new-reading', question: prev['old-reading'], reading: { outcome: 'ambiguous', unresolved: 'A later correction withdrew that reading.' } },
		{ kind: 'corrects', target: `${prev['old-reading']}/reading`, replacement: 'new-reading', reason: 'The words did not settle the name.' });
	await f.view('reading-corrected', 1132, url(correction, correction.stage), page => openedRow(page, prev['old-reading']));
	await f.view('corrected', 384, url(correction, prev.old), page => page.getByRole('complementary', { name: 'Correction notice' }).getByText(/Do not rely on this one/).waitFor());
	await f.view('replacement', 384, url(correction, later.new), page => page.getByRole('complementary', { name: 'Corrects earlier content' }).waitFor());
}

async function overview(f: Fixture) {
	const early = historical(7, title, false, agentTitle).filter(record =>
		!('id' in record && ['old-3', 'old-4', 'old-7'].includes(record.id!)) &&
		!('question' in record && ['old-3', 'old-4', 'old-6'].includes(record.question!)));
	const general = f.migrate('overview-return', early);
	const first = f.send(general, words('old-6', 'Only PikPak.', { outcome: 'resolved', decision: 'PikPak', basis: 'You named only PikPak.' }), ...[1, 2, 3].map(assumed), doc('reply', 'Reply · what agent access means'), round(now, q('first-wait', agentTitle)));
	const pages = await Promise.all(themes.map(theme => f.openPage(theme, 1100)));
	try {
		for (const { page } of pages) { await f.go(page, url(general)); await page.getByText('First visit in this browser', { exact: false }).waitFor(); await page.goto('about:blank'); }
		f.send(general, round(now, q('eight', themeTitle)), { ...doc('reply2', 'Reply · what agent access means', 'The agent can read and operate the controls.'), revises: first.reply }, topic('bridge', 'Agent bridge'));
		for (const [i, { page, errors }] of pages.entries()) {
			await f.go(page, url(general)); await page.getByRole('heading', { name: 'Changed since you last looked · 2' }).waitFor();
			await f.shot('return', page, themes[i]!, { errors });
		}
	} finally { await Promise.all(pages.map(({ page }) => page.context().close())); }
	const old = f.migrate('finished-overview', historical(10));
	f.send(old, ...Array.from({ length: 16 }, (_, i) => assumed(i + 1))); f.finish(old);
	for (const name of ['to-spec', 'to-tickets']) f.finish(f.stage(old, name));
	for (const [name, count] of [['prototype', 3], ['implement-spec', 9]] as const) {
		const stage = f.stage(old, name), ids = Array.from({ length: count }, (_, i) => `settled-${i}`);
		f.send(stage, round('Shipped. The pull request is merged and every task is done.', ...ids.map((ref, i) => q(ref, `Keep supporting item ${i + 1}?`))), ...ids.map(ref => pick(ref)));
		f.finish(stage);
	}
	f.close(old);
	await f.view('old', 1100, url(old), async page => { await page.reload(); await page.getByRole('heading', { name: 'Decided · 22 questions, 16 agent decisions' }).waitFor(); });

	const project = f.newProject('observations');
	const provider = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: req => Response.json({ observed_at: new Date().toISOString(), records: new URL(req.url).pathname === '/prs' ? [{ name: '#612 UI SDK recipe', state: 'open' }] : [{ name: 'reader tests', state: 'passed' }, { name: 'lint', state: 'failed' }] }) });
	try {
		const config = join(project, 'docs/vstack'); mkdirSync(config, { recursive: true });
		for (const [kind, path] of [['code-host', 'prs'], ['ci', 'ci']]) writeFileSync(join(config, `${kind}.md`), `- Flow observation: ${JSON.stringify({ adapter: 'http-json', url: `${provider.url.origin}/${path}`, poll_seconds: 1 })}\n`);
		const grill = f.open(title); f.finish(grill);
		for (const skill of ['to-spec', 'to-tickets']) f.finish(f.stage(grill, skill));
		const late = f.stage(grill, 'implement-spec');
		const titles = ['Write the spec', 'Cut the tickets', 'Build the design skill', 'Run the real PikPak test', 'Update the docs'];
		const status = 'The spec is written and cut into five tickets. Three are built.';
		const proof = f.send(late, ...[1, 2, 3].map(assumed), round(status, ...history(10)), ...history(10).map(item => pick(item.ref)),
			...titles.map((title, i) => ({ kind: 'task', ref: `work-item-${i}`, title, ...(i < 3 ? { state: 'done', evidence: ['The fixture marks this task checked.'] } : {}) })),
			{ kind: 'blocker', ref: 'wait', text: 'Waiting for your answer to Q11.', tasks: ['work-item-3'] }, { kind: 'end-state', requested: 'shipped' }, doc('reply', 'Reply · what agent access means'),
			{ kind: 'wayfinder', tickets: titles.map((title, i) => ({ id: `${i + 1}`, title, url: `https://example.test/tickets/${i + 1}`, blockers: [[], ['1'], [], ['2', '3'], ['4']][i], state: i < 3 ? 'resolved' : i === 3 ? 'blocked' : 'frontier' })) });
		const pages = await Promise.all(themes.map(theme => f.openPage(theme, 1320)));
		try {
			for (const { page } of pages) { await f.go(page, url(late)); await page.getByText('First visit in this browser', { exact: false }).waitFor(); await page.goto('about:blank'); }
			f.send(late, round(status, q('test', 'Run the real PikPak test?', { clears: proof.wait })), { ...doc('reply2', 'Reply · what agent access means'), revises: proof.reply }, topic('bridge', 'Agent bridge'), doc('result', 'Ways to reach PikPak, compared'), doc('fourth', 'Reply · next steps'));
			for (const [i, { page, errors }] of pages.entries()) {
				await f.go(page, url(late)); await unfold(page, /^Progress /); await unfold(page, /^3 decisions the agent made/);
				await page.getByText('reader tests', { exact: true }).waitFor(); await page.getByRole('figure').getByRole('img').locator('svg').waitFor();
				await f.shot('expanded', page, themes[i]!, { errors });
				for (const [name, label] of [['open-wait', /Q11.*Run the real PikPak test/], ['more-changes', '1 more'], ['more-decisions', '9 more questions']] as const) {
					const control = button(page, label).first(); await control.click(); await f.shot(name, page, themes[i]!, { errors }); await control.click();
				}
			}
		} finally { await Promise.all(pages.map(({ page }) => page.context().close())); }
	} finally { provider.stop(true); }
}

async function menus(f: Fixture) {
	const { established: flow, r, caption } = await seedAccess(f, [{ type: 'stage', id: 'open-pr', skill: 'open-pr', state: 'not-started', order: 2 }]);
	const working = f.stage(flow, 'compare-attempts');
	f.send(working, doc('design-output', 'Compare three routes'), ...['Controls', 'Design', 'Files', 'Fonts'].map(text => topic(text.toLowerCase(), text)));
	for (const skill of ['to-spec', 'to-tickets', 'implement-spec']) {
		const done = f.stage(flow, skill, '--ticket', '612'); f.send(done, doc('output', `Output of ${skill}`)); f.finish(done);
	}
	const openMenu = (name: string, key?: string) => async (page: Page) => {
		if (key) await page.keyboard.press(key); else await button(page, name).click();
		const panel = page.getByRole('dialog', { name, exact: true }); await panel.waitFor();
		if (key) {
			await page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' });
			if (!(await button(page, name).evaluate(el => document.activeElement === el))) throw Error(`${name} did not restore focus`);
			await button(page, name).click(); await panel.waitFor();
		}
	};
	const current = url(flow, r.current);
	await f.view('contents', 1100, current, async page => { await page.getByRole('img', { name: caption }).locator('svg').waitFor(); await openMenu('Contents', 'g')(page); });
	await f.view('stages', 1100, current, async page => { await page.getByRole('img', { name: caption }).locator('svg').waitFor(); await openMenu('Stages', 'm')(page); });
	await f.view('editorial-stages', 988, current, openMenu('Stages'));
	await f.view('editorial-contents', 988, url(flow), openMenu('Contents'));
	await f.view('reader', 988, url(flow), openMenu('Reader'));
	await f.view('narrow', 988, current, async page => {
		const bar = page.getByRole('navigation', { name: 'Flow navigation' });
		await bar.getByRole('link', { name: 'All tasks', exact: true }).waitFor();
		await bar.getByRole('link', { name: title, exact: true }).waitFor();
		const pill = bar.getByRole('button', { name: /^Needs you · (?:\d+ of )?2$/ });
		await pill.waitFor();
		if ((await pill.innerText()).trim() !== '2') throw Error('Narrow bar does not show the waiting count');
		if (await page.evaluate(() => document.documentElement.scrollWidth !== innerWidth)) throw Error('Narrow bar overflows');
		for (const name of ['Stages', 'Contents', 'Reader']) {
			await openMenu(name)(page);
			await page.keyboard.press('Escape');
			await page.getByRole('dialog', { name, exact: true }).waitFor({ state: 'hidden' });
		}
		await page.mouse.click(1, 1);
	}, { width: 400 });
}

async function tasks(f: Fixture) {
	const last = Date.now();
	const blocker = f.open('PikPak design storage'); f.send(blocker, { kind: 'blocker', text: 'Two PikPak tokens are missing.' });
	const speed = f.open('Speed up the test suite'); f.send(speed, round('The test plan is ready.', q('long', 'May I run the long checks? About 40 minutes.')));
	const sdk = f.open(title);
	f.send(sdk, round(now, q('next', agentTitle), q('theme', themeTitle)));
	const rewrite = f.open('Flow page UI rewrite'); f.send(rewrite, round('The reader scope is settled.', q('entry', 'What should the page open on?')));
	editStoredFlow(f.home, blocker.flow, state => { state.progress!.blockers[0]!.opened = new Date(last - 4 * 60_000).toISOString(); });
	for (const [index, task] of [speed, sdk, rewrite].entries()) {
		editStoredFlow(f.home, task.flow, state => { state.rounds[0]!.time = new Date(last - (3 - index) * 60_000).toISOString(); });
	}
	const working = f.open('ovnfs integration', 'to-spec'); f.send(working, round('Writing the spec.', q('spec', 'Keep the current release plan?')), pick('spec'));
	const stalled = f.open('Update upstreams', 'implement');
	f.send(stalled, round('Was comparing 76 skills with their new versions.', q('compare', 'Keep the current comparison?')), pick('compare'));
	const lastActivity = Date.now() - 3 * 60 * 60_000;
	storedActivity(f.home, stalled.flow, lastActivity);
	writeFileSync(join(f.out, 'stalled-clock.json'), JSON.stringify({ flow: stalled.flow, lastActivity, fixture: 'stored revision clock only' }));
	for (const text of ['Old workspace report', 'Serial tests for triage', 'Explain figures in native chat', 'Flow panel misses pickers']) {
		const quiet = f.open(text, 'implement');
		if (text === 'Explain figures in native chat' || text === 'Flow panel misses pickers') f.send(quiet, { kind: 'end-state', requested: 'shipped', reached: 'shipped', evidence: ['This fixture records delivered work.'] });
		f.finish(quiet); f.close(quiet);
	}
	const list = await f.tasksURL(sdk);
	await f.view('list', 1100, list, page => page.getByRole('region', { name: 'Needs you · 5 in 4 tasks · oldest first' }).waitFor());
	await f.view('open-wait', 860, list, async page => { await button(page, title).click(); await page.getByRole('link', { name: 'Open the task' }).waitFor(); });
	await f.view('stalled', 860, list, async page => {
		await button(page, 'Update upstreams').press('Enter');
		await page.getByText('Last activity', { exact: true }).waitFor();
	});
	await f.view('more', 860, list, async page => { await button(page, '1 more').click(); await button(page, 'Old workspace report').waitFor(); });
	f.newProject('draft');
	const draft = f.open(title, 'to-spec');
	const caption = 'How the design reaches later steps';
	const result = { kind: 'result', ref: 'spec', shape: 'document', title: 'Spec: UI SDK controls and the OpenPencil design handoff',
		summary: 'vstack recommends UI SDK for controls. Designs are agreed in OpenPencil and handed to implementation as a saved file.',
		sections: ['What changes for people using vstack', 'What stays the same', 'How we will know it works', 'Decisions behind this spec'].map(heading => ({ heading, blocks: [{ prose: 'Later steps use the agreed saved file.' }] })),
		sources: ['The approved UI guide', 'The design worksheet', 'The prototype screenshots', 'The verify notes'], attachments: ['draft-graph'] };
	const seed = f.send(draft, background, round('Every decision is made. A first draft of the spec is out.', q('decision', 'Keep the approved plan?')), pick('decision'),
		graph(f, 'draft-graph', caption, 'flowchart LR\n a[OpenPencil] --> b["one skill"] --> c[("approved copy")] --> d["later steps"]\n class a external\n class b changed\n class c store\n'), result);
	f.send(draft, { ...result, ref: 'spec-revised', revises: seed.spec, attachments: [seed['draft-graph']], sections: result.sections.map((section, i) => i ? section : { ...section, blocks: [{ prose: 'OpenPencil designs are agreed before a build starts.' }] }) });
	const other = f.open('Other release decisions'); f.send(other, round('Three items are ready.', ...history(3)));
	await f.view('draft', 1100, url(draft, seed.spec), async page => {
		await page.getByRole('link', { name: '3 waiting in other tasks', exact: true }).waitFor();
		await page.getByRole('img', { name: caption }).locator('svg').waitFor();
	});
	f.newProject('quiet-only');
	const quiet = f.open('Quiet release', 'implement'); f.finish(quiet);
	await f.view('empty', 860, await f.tasksURL(quiet), page => page.getByText('Nothing is waiting on you. No agents are working.', { exact: true }).waitFor());
}

export async function stages(f: Fixture, group: string) {
	const run = { questions, history: historyCases, overview, menus, tasks }[group];
	if (!run) throw Error(`Unknown Stage capture group ${group}`);
	await run(f);
}
