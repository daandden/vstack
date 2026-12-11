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
const firstWords = 'give me the beneficial of UI SDK agent ready, what does this even means?';
const background = { kind: 'background', ref: 'background', title: 'three linked changes to how vstack builds web UI', summary: 'vstack would recommend UI SDK for controls, agree designs in OpenPencil, and ship a ui-sdk skill.',
	sections: [{ heading: 'What exists today', body: 'The reader uses Reka controls and hand-written styles. Designs are described in words.' }, { heading: 'What this work decides', body: 'Which library, which design tool, and how an agreed design reaches the people who build it.' }],
	sources: ['spec.md at 1a2b3c4d5e6f, where this result was captured from', 'docs/adr/20261126-design-baseline.md'] };
export const topic = (ref: string, title: string) => ({ kind: 'topic', ref, title, summary: 'How users and agents read the page.', body: 'The reader uses the approved design.', sources: ['Local reader review'] });
export const doc = (ref: string, title: string, prose = 'The saved design records what changes.') => ({ kind: 'result', shape: 'document', ref, title, sections: [{ heading: 'Notes', blocks: [{ prose }] }] });
export const option = (label: string, gain: string, cost: string, extra: object = {}) => ({ label, does: label, gains: [gain], costs: [cost], ...extra });
// The frames show short answers ("You: later"), so these titles carry short option labels.
const SHORT: Record<string, string[]> = {
	'Move the reader to UI SDK now?': ['later', 'now'], 'Move the reader to UI SDK in this work?': ['later', 'now'],
	'Style UI SDK with our own colours only?': ['yes', 'no'], 'Style UI SDK with our own styles only?': ['yes', 'no'],
	'Keep local edits to the interface guide?': ['yes', 'no'], "Keep vstack's edits in the UI SDK skill?": ['yes', 'no'],
	'Call the new source the interface guide?': ['yes', 'no'], 'Call the new source UI SDK?': ['yes', 'no'],
	[handoff]: ['approved copy', 'live editor'], 'Where is the agreed design kept?': ['Git', 'PikPak'],
	'Name the design skill after OpenPencil?': ['yes', 'no'], 'Call the saved file a Design baseline?': ['yes', 'no'],
	'Call the agreed design a Design baseline?': ['yes', 'no'], 'How do agents reach PikPak?': ['official tool', 'two tokens', 'rclone'],
	[agentTitle]: ['every new screen', 'only when the spec asks'], [themeTitle]: ['our theme', 'tool colours'],
};
export const q = (ref: string, title: string, extra: { brief?: object; options?: object[]; [key: string]: unknown } = {}) => {
	const name = title.replace(/\?$/, '');
	const { brief, options = SHORT[title]?.map((label, i) => option(label, `Answering ${label} settles ${name}.`, `A later check covers ${label} for ${name}.`, { does: `${label}: ${name}.`, ...(i ? {} : { as_today: true }) })) ?? [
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
const nonAnswer = (question: string, status: string) => ({ kind: 'answer', question, response: { status, ...(['headless', 'timed-out'].includes(status) ? { picks: ['A'] } : {}) } });
const ASSUMED = [
	['Compare the two design tools by drawing the same screen in each', 'Draw the checkout screen in both, then compare.', 'A test settles it, and both drawings can be thrown away.'],
	['Screens get agent access only when asked', 'Leave the agent step out unless a spec asks for it.', 'It kept the first draft small.'],
	['Call the new source ui-sdk', 'ui-sdk', 'It matches the package name.'],
];
const assumed = (n: number) => {
	const [decision, choice, why] = ASSUMED[n - 1] ?? [`Keep recorded approach ${n}`, `Use recorded approach ${n}.`, `It keeps the work within the agreed scope for example ${n}.`];
	return { kind: 'assumed', ref: `agent-decision-${n}`, decision, pick: choice, why };
};
const url = (f: Receipt, hash = '') => `${f.live.url}${hash ? `#${hash}` : ''}`;
const numbered = ['Move the reader to UI SDK now?', 'Style UI SDK with our own colours only?', 'Keep local edits to the interface guide?', 'Call the new source the interface guide?', handoff, 'Where is the agreed design kept?', agentTitle, themeTitle, 'Call the saved file a Design baseline?', 'How do agents reach PikPak?'];
const history = (count: number) => numbered.slice(0, count).map((title, i) => q(`history-${i + 1}`, title));
const historical = (count: number, label = title, finished = false, lastTitle?: string) => [
	{ type: 'page', id: 'page', title: label }, { type: 'stage', id: 'grill', skill: 'grill-with-docs', state: finished ? 'finished' : 'in-progress', order: 1 },
	{ type: 'round', id: 'old-round', stage: 'grill', time: new Date(Date.now() - 12 * 60_000).toISOString(), session: 1, round: 1 },
	...history(count).map((item, i) => ({ type: 'question', id: `old-${i + 1}`, round: 'old-round', q: i + 1, title: i + 1 === count && lastTitle ? lastTitle : item.title, description: item.description, options: item.options.map((o, j) => ({ ...o, label: `${String.fromCharCode(65 + j)}. ${(o as { label: string }).label}` })) })),
	...Array.from({length: count - Number(!!lastTitle)}, (_, i) => ({ type: 'answer', question: `old-${i + 1}`, picks: ['A'] })),
];
const graph = (f: Fixture, ref: string, caption: string, code: string, extra: object = {}) => {
	const path = `${ref}.mmd`;
	f.file(path, code);
	return { kind: 'attachment', type: 'mermaid', ref, caption, path, origin: 'Written for this question', ...extra };
};
const visual = (ref: string, extra?: string) => ({ figures: [{ attachment: ref, kind: 'option-diagram' }, ...(extra ? [{ attachment: extra, kind: 'context-diagram' }] : [])], needs: [{ kind: 'option-diagram', need: 'See how A and B differ.' }, ...(extra ? [{ kind: 'context-diagram', need: 'See how the bridge works.' }] : [])] });
const access = [
	option('Only when the spec asks', 'Screens stay simpler. A spec opts in when a product wants agents.', 'Agents cannot use a screen until its spec asks.', { recommended: 'Letting agents run an app is a product choice. Each app should make it.',
	}),
	option('Every new screen', 'Agents can test and operate every screen built with this guide.', 'Each screen keeps one more setup step and one more test.', { as_today: true,
		does: "The UI SDK guide ends every recipe with a step that lets agents call the screen's actions, and a test that an agent can do so. Keeping the step means every vstack screen ships it." }),
];
const accessLead = "In a checkout test, an agent could fill in the address and press Pay. Today vstack's guide, like UI SDK's own, requires agent access and a test on every new screen.";
const accessCaption = 'When a new screen gets agent access under A and under B';
const accessGraphs = (f: Fixture) => [
	graph(f, 'access', accessCaption, 'flowchart LR\n n["A new screen"] -->|A| s{"Its spec asks?"}\n n -->|B| t["Agent access and its test"]\n s -->|yes| t\n s -->|no| x["No agent access"]\n class t changed\n'),
	graph(f, 'bridge', 'How an agent reaches a screen', 'flowchart LR\n a["AI agent"] --> b["UI SDK bridge"]:::changed --> s[Screen]\n y([You]):::actor --> s\n'),
];
const currentAccess = (reply: string, again: string, extra: object = {}) => q('current', agentTitle, {
	description: accessLead, options: access, again, results: [reply], ...visual('access', 'bridge'),
	today: [{ text: 'Every recipe has the step. Both example apps follow it.', source: 'UI SDK guide, the agent step · SKILL.md, lines 33 to 35' }],
	terms: [{ term: 'Agent bridge', text: 'The part of UI SDK that lets an agent act on a screen.' }],
	brief: { ask_reason: 'taste', evidence_checked: 'The UI SDK guide and both example apps. Neither says who should decide.',
		asked_again_because: 'The first time you asked what it means. The reply is linked under Sources.', unblocks: 'I finish the skill text', undo: 'Easy to change later' },
	...extra,
});
const expanded = (page: Page, name: string | RegExp) => button(page, name).first().and(page.locator('[aria-expanded=true]')).waitFor();
const unfoldIfPresent = async (page: Page, name: string | RegExp) => { if (await button(page, name).count()) await unfold(page, name); };

async function seedAccess(f: Fixture, moreHistory: object[] = []) {
	const records = historical(7, title, false, agentTitle).filter(record =>
		!('id' in record && ['old-3', 'old-4'].includes(record.id!)) &&
		!('question' in record && ['old-3', 'old-4'].includes(record.question!)));
	const established = f.migrate('agent-access', [...records, ...moreHistory]);
	const reply = f.send(established, background, ...[1, 2, 3].map(assumed), words('old-7', firstWords, { outcome: 'question', unresolved: 'Explain the agent bridge.' }), doc('reply', 'Reply · what agent access means')).reply!;
	const r = f.send(established, ...accessGraphs(f), round(now, currentAccess(reply, 'old-7'), q('next', themeTitle)));
	return { established, r, caption: accessCaption };
}

// Native authoring keeps round headings; numbers run Q1 to Q6 where the frames skip Q3 and Q4.
async function seedNative(f: Fixture, reopen = true) {
	const flow = f.open(title);
	const first = f.send(flow, background, ...[1, 2, 3].map(assumed), round(now, q('first', numbered[0]!), q('second', numbered[1]!)));
	const second = f.send(flow, pick(first.first!), pick(first.second!), round(now, q('handoff', handoff), q('kept', 'Where is the agreed design kept?'), q('asked', agentTitle, { options: access })));
	const reply = f.send(flow, pick(second.handoff!), words(second.kept!, 'Only PikPak.', { outcome: 'resolved', decision: 'PikPak', basis: 'You named only PikPak.', maps_to: 'B' }),
		words(second.asked!, firstWords, { outcome: 'question', unresolved: 'Explain the agent bridge.' }), doc('reply', 'Reply · what agent access means')).reply!;
	f.send(flow, { ...doc('reply-2', 'Reply · what agent access means', 'An agent can press, type, and read on a screen.'), revises: reply });
	const r = f.send(flow, ...accessGraphs(f), round(now, currentAccess(reply, second.asked!, reopen ? { reopens: first['agent-decision-2'] } : {}), q('next', themeTitle)));
	return { flow, r };
}

const SHIPPED_DECISIONS = [
	'The reader keeps its controls for now. Its move is a later spec.', 'UI SDK uses our own styles only.', "vstack keeps its edits in the UI SDK skill.", 'The new source is called UI SDK.',
	'Later steps build from the approved copy of the design.', 'The agreed design is the saved file, kept in PikPak.', 'Every new screen built with the UI guide gets agent access.',
	'The design skill is named after OpenPencil.', 'The agreed design is called a Design baseline.', 'Agents reach PikPak with the official tool and two tokens.',
];
// One coherent native Flow for the old-Flow frames: six grill rounds, a Summary, then the later Stages.
async function seedShipped(f: Fixture, beforeAnswers?: (flow: Receipt, q7: string) => Promise<void>, afterAnswers?: () => Promise<void>) {
	const flow = f.open(title);
	const firstTitles = ['Move the reader to UI SDK in this work?', 'Style UI SDK with our own styles only?', "Keep vstack's edits in the UI SDK skill?", 'Call the new source UI SDK?'];
	const r1 = f.send(flow, background, ...Array.from({ length: 10 }, (_, i) => assumed(i + 1)), round('Four first choices are open.', ...firstTitles.map((t, i) => q(`first-${i + 1}`, t))));
	f.send(flow, ...firstTitles.map((_, i) => pick(r1[`first-${i + 1}`]!)));
	const r2 = f.send(flow, round('The handoff and storage questions are open.', q('handoff', handoff), q('git', "Keep the agreed design in the project's Git?"), q('access', agentTitle, { description: accessLead, options: access }), q('name', 'Name the design skill after OpenPencil?')));
	const replies = f.send(flow, pick(r2.handoff!), words(r2.git!, 'can we store it somewhere else, like R2 or PikPak?', { outcome: 'question', unresolved: 'Check other places.' }),
		words(r2.access!, firstWords, { outcome: 'question', unresolved: 'Explain the agent bridge.' }), pick(r2.name!),
		doc('reply-access', 'Reply · what agent access means'), doc('reply-place', 'Reply · where design files can live, and PikPak'));
	if (beforeAnswers) f.send(flow,
		doc('tool-review', 'Result · controls reviewed', 'The proposed controls belong in the web guide.'),
		doc('theme-review', 'Reply · styling the controls', 'The controls can inherit the project theme.'),
		doc('baseline-review', 'Result · design file handoff', 'Later steps use the saved design file.'));
	const r3 = f.send(flow, ...accessGraphs(f), round('Storage and agent access are asked again.',
		q('kept', 'Where is the agreed design kept?', { again: r2.git, brief: { asked_again_because: 'You asked where else the design could live.' } }),
		currentAccess(replies['reply-access']!, r2.access!, { ref: 'access-again', brief: { ask_reason: 'taste', evidence_checked: 'The UI SDK guide and both example apps. Neither says who should decide.', asked_again_because: 'The first time you asked what it means. The reply is linked under Sources.', unblocks: 'I finish the skill text', undo: 'Easy to change later' } }),
		q('baseline', 'Call the agreed design a Design baseline?')));
	await beforeAnswers?.(flow, r3['access-again']!);
	f.send(flow, words(r3.kept!, 'Only PikPak.', { outcome: 'resolved', decision: 'PikPak', basis: 'You named only PikPak.', maps_to: 'B' }), pick(r3['access-again']!, 'B'), pick(r3.baseline!));
	if (afterAnswers) f.send(flow,
		doc('design-file', 'Result · how the file is handed on', 'The spec names the saved design file.'),
		doc('approval', 'Reply · which design is approved', 'The approved file records the agreed frames.'),
		doc('pickup', 'Result · reading the approved file', 'Later steps find the file by its identifier.'),
		doc('integrity', 'Result · checking the approved file', 'The digest identifies the agreed bytes.'),
		doc('reader-plan', 'Reply · the next reader work', 'A separate spec covers changes to the reader.'));
	await afterAnswers?.();
	let reach = f.send(flow, round('The route to PikPak is open.', q('reach', 'How do agents reach PikPak?', { multi: true }))).reach!;
	f.send(flow, words(reach, 'which tokens does it need?', { outcome: 'question', unresolved: 'Name the tokens.' }));
	reach = f.send(flow, round('The route to PikPak is open.', q('reach', 'How do agents reach PikPak?', { multi: true, again: reach, brief: { asked_again_because: 'You asked which tokens it needs.' } }))).reach!;
	f.send(flow, words(reach, 'and does rclone work too?', { outcome: 'question', unresolved: 'Compare the official tool with rclone.' }), doc('compared', 'Result · ways to reach PikPak, compared'));
	reach = f.send(flow, round('The routes are compared.', q('reach', 'How do agents reach PikPak?', { multi: true, again: reach, brief: { asked_again_because: 'You asked whether rclone works.' } }))).reach!;
	f.send(flow, { kind: 'answer', question: reach, response: { status: 'answered', picks: ['A', 'B'] } }, doc('brief', 'Result · architecture brief'));
	const decided = [...firstTitles.map((_, i) => r1[`first-${i + 1}`]!), r2.handoff!, r3.kept!, r3['access-again']!, r2.name!, r3.baseline!, reach];
	f.send(flow, { kind: 'close', decisions: decided.map((question, i) => ({ question, text: SHIPPED_DECISIONS[i]! })) });
	f.finish(flow);
	for (const skill of ['to-spec', 'to-tickets']) { const done = f.stage(flow, skill); f.send(done, doc('output', skill === 'to-spec' ? 'Spec: UI SDK controls and the OpenPencil design handoff' : 'Tickets for the UI SDK recipe')); f.finish(done); }
	let n = 11;
	for (const [skill, count, picks] of [['prototype', 3, 3], ['implement-spec', 9, 3]] as const) {
		const stage = f.stage(flow, skill), ids = Array.from({ length: count }, (_, i) => `settled-${i}`);
		const shipped = skill === 'implement-spec';
		const status = shipped ? 'Shipped. The pull request is merged and every task is done.' : 'The prototype answered its three questions.';
		const refs = f.send(stage, ...Array.from({ length: picks }, () => assumed(n++)), round(status, ...ids.map((ref, i) => q(ref, `Keep supporting item ${i + 1}?`))),
			...(shipped ? [...['Write the spec', 'Build the design skill', 'Run the real PikPak test', 'Update the docs'].map(title => ({ kind: 'task', title, state: 'done', evidence: ['The fixture marks this task checked.'] })),
				{ kind: 'pr', ref: 'pr', title: '#612 UI SDK recipe', url: 'https://example.test/pull/612', state: 'merged' },
				{ kind: 'end-state', requested: 'shipped', reached: 'shipped', evidence: ['The pull request is merged.'] }] : []));
		f.send(stage, ...ids.map(ref => pick(refs[ref]!)));
		f.finish(stage);
	}
	return Object.assign(flow, { q7: r3['access-again']! });
}

async function questions(f: Fixture) {
	const { established, r, caption } = await seedAccess(f);
	const current = url(established, r.current);
	const visibleFigure = (page: Page) => page.getByRole('img', { name: caption }).locator('svg').waitFor();
	const card = (page: Page) => page.locator(`[data-stage-card][data-reading="${r.current}"]`).waitFor();
	await f.view('reask', 1100, current, visibleFigure, { check: card });
	const folds = ['Details', /^Why I am asking you/, /^Sources/];
	await f.view('folds', 1221, current, async page => {
		await visibleFigure(page);
		for (const name of folds) await unfold(page, name);
	}, { check: async page => { for (const name of folds) await expanded(page, name); } });
	const native = await seedNative(f);
	const nativeOpen = ['Earlier in this Stage', 'decisions the agent made', 'Later in this Stage'].map(text => new RegExp(`^(3 )?${text}`));
	await f.view('earlier-later', 1540, url(native.flow, native.r.current), async page => {
		await page.getByRole('img', { name: caption }).locator('svg').waitFor();
		const box = () => page.locator('[data-stage-card]').evaluate(el => el.getBoundingClientRect().top);
		const before = await box();
		await unfold(page, /^Earlier in this Stage/);
		if (Math.abs(await box() - before) > 1) throw Error('Opening Earlier moved the card on screen');
		await unfold(page, /^3 decisions the agent made/); await unfold(page, /^Later in this Stage/);
	}, { check: async page => { for (const name of nativeOpen) await expanded(page, name); } });

	const complex = f.open('ovnfs integration');
	const cNow = 'Three designs were compared. All three keep the three long jobs in vstack.';
	f.send(complex, round(cNow, ...history(2)), pick('history-1'), pick('history-2'), ...Array.from({length: 7}, (_, i) => doc(`analysis-${i}`, `Working copy evidence ${i + 1}`)));
	const copiesCaption = 'Who makes the working copies under A and under B';
	const c = f.send(complex, graph(f, 'copies', copiesCaption, 'flowchart LR\n s["4 short jobs"] -->|A| o[omp]\n s -->|B| v["vstack helper"]\n l["3 long jobs"] --> v\n v --> c["copy tool"]\n class o changed\n class c external\n'), round(cNow, q('complex', 'Move four copy-making jobs from vstack to omp now, for about four tickets?', {
		description: 'Agents work in their own copy of the project so they do not disturb you. Today vstack makes every copy itself, for seven kinds of job. When the copy tool changes, all seven need fixing.',
		options: [option('Move four jobs to omp', 'Only the three long jobs still need fixing when the copy tool changes.', 'Four jobs change route. Each needs a test run first, about one ticket each.', { recommended: 'Fewest repairs. The three jobs omp cannot do yet stay where they are.' }),
			option('Keep all seven in vstack', 'Nothing moves. One small cleanup.', 'All seven still need fixing whenever the copy tool changes.', { as_today: true })],
		bigger: true, ...visual('copies'), today: Array.from({ length: 6 }, (_, i) => ({ text: `Working copy evidence ${i + 1}.`, source: `Review ${i + 1}` })), brief: { unblocks: 'I write the spec', undo: 'Some work to undo: one job at a time' } })));
	const copies = (page: Page) => page.getByRole('img', { name: copiesCaption }).locator('svg').waitFor();
	await f.view('complex', 1100, url(complex, c.complex), copies, { check: copies });
	const three = f.open(title);
	const threeTitle = "Move the reader's controls to UI SDK as part of this work?";
	const t = f.send(three, doc('changes', 'Seven controls'), doc('places', 'Nine places'), round('The reader still uses seven older controls.', q('three', threeTitle, {
		description: 'vstack would recommend UI SDK for new pages. The reader itself still uses its seven older controls, in nine places.',
		options: [
			option('Yes, in this work', 'The reader follows the same recommendation as every other page.', 'Seven controls and nine places to rewrite and check in the browser.', { recommended: 'The move is small, and one stack is simpler than two.' }),
			option('No, keep the old controls', 'Only the recommendation text changes.', 'The reader and the recommendation disagree, with no move planned.', { as_today: true }),
			option('Move after UI SDK leaves beta', 'This work stays small. The move gets its own spec later.', 'The reader and the recommendation disagree until then, with no date.'),
		],
		brief: { undo: 'Easy to change later', unblocks: 'I ask about styling' },
		today: [{ text: 'The reader uses seven controls.', source: 'Seven controls' }, { text: 'The controls appear in nine places.', source: 'Nine places' }],
	}), ...history(3)));
	const threeHeading = (page: Page) => page.getByRole('heading', { name: threeTitle }).waitFor();
	await f.view('three-choices', 1100, url(three, t.three), threeHeading, { check: threeHeading });
	const old = f.open(title);
	const evidence = f.send(old, round(now, ...history(4)), ...[1, 2, 3, 4].map(n => pick(`history-${n}`)), ...Array.from({length: 4}, (_, i) => doc(`comparison-${i}`, `Design evidence ${i + 1}`)));
	const designCaption = 'How the design reaches later steps under A and under B';
	const o = f.send(old, graph(f, 'design', designCaption, 'flowchart LR\n p[OpenPencil] -->|A| u["one skill"] --> c[("approved copy")] --> l["later steps"]\n p -->|B| l\n class p external\n class u changed\n class c store\n'),
		round('Neither handoff exists yet. All three designs recommend the approved copy.', q('old-open', handoff, {
			description: 'Agents will build from your OpenPencil designs. Either one skill saves the version you approved and later steps use that copy, or each step opens the live editor itself.',
			options: [option('Approved copy', 'Later steps use the saved copy. You can close the editor.', 'Each change must name its design. Nothing finds it automatically.', { recommended: 'All three designs chose it: later steps work with the editor closed.' }),
				option('Live editor', 'Planning, building, and checking each open the design themselves.', 'The editor must stay open for checks, and four skills must know the design tool.')],
			bigger: true, ...visual('design'), results: [0, 1, 2, 3].map(i => evidence[`comparison-${i}`]!), today: [{ text: 'No handoff exists yet.', source: 'The design worksheet' }],
			brief: { undo: 'A can grow into B later. B is hard to take back.' } }), q('six', numbered[5]!), q('seven', agentTitle),
		q('no-recommendation', themeTitle, { description: 'OpenPencil has its own colours. Our pages use Catppuccin.', options: [option('Our theme', 'A design looks like the finished page.', 'Each design file needs our colours set up once.'), option("The tool's own colours", 'Nothing to set up.', 'Designs and pages look different.', { as_today: true })], brief: { undo: 'Easy to change later' },
			today: [{ text: "OpenPencil has its own colours.", source: "OpenPencil design worksheet" }, { text: "Our pages use Catppuccin.", source: "Catppuccin reader theme" }] })));
	const designFigure = (page: Page) => page.getByRole('img', { name: designCaption }).locator('svg').waitFor();
	await f.view('old-open', 1100, url(old, o['old-open']), designFigure, { check: designFigure });
	const noRecommendation = async (page: Page) => {
		await page.getByText('Both work. It is your taste.', { exact: false }).waitFor();
		await button(page, /^Sources · 2$/).waitFor();
	};
	await f.view('no-recommendation', 1072, url(old, o['no-recommendation']), noRecommendation, { check: noRecommendation });
	await f.view('enlarged', 720, url(old, o['old-open']), async page => {
		await designFigure(page);
		const enlarge = button(page, `Enlarge figure: ${designCaption}`);
		await enlarge.press('Enter');
		const dialog = page.getByRole('dialog', { name: designCaption });
		const fit = dialog.getByRole('button', { name: 'Fit', exact: true });
		const larger = dialog.getByRole('button', { name: '150%', exact: true });
		await larger.click();
		if (await larger.getAttribute('aria-pressed') !== 'true') throw Error('Figure zoom did not change');
		await fit.click();
		if (await fit.getAttribute('aria-pressed') !== 'true') throw Error('Fit did not restore figure scale');
		await page.keyboard.press('Escape');
		await dialog.waitFor({ state: 'hidden' });
		if (!(await enlarge.evaluate(el => document.activeElement === el))) throw Error('Escape did not return figure focus');
		await enlarge.click();
		await dialog.getByRole('button', { name: 'Source', exact: true }).click();
	}, { check: async page => {
		const dialog = page.getByRole('dialog', { name: designCaption });
		await dialog.getByText('Written for this question', { exact: true }).waitFor();
		await dialog.getByText('Mermaid diagram', { exact: false }).first().waitFor();
	} });
	// The old Flow's Q7: open on its second ask, then the answer and every later round arrive in place.
	f.newProject('shipped-answer');
	const answering = await Promise.all(themes.map(theme => f.openPage(theme, 1100)));
	try {
		let q7 = '';
		const answered = async (page: Page) => {
			const card = page.locator(`[data-stage-card][data-reading="${q7}"]`);
			await card.getByText('your pick', { exact: true }).waitFor();
			await card.getByRole('button', { name: /^Reply · what agent access means/ }).waitFor();
			await button(page, /^Earlier in this Stage.*16 entries/).waitFor();
			await button(page, /^Later in this Stage.*6 entries/).waitFor();
			await page.getByRole('navigation', { name: 'Flow navigation' }).getByText('your answer just arrived', { exact: true }).waitFor({ state: 'hidden', timeout: 10000 });
		};
		await seedShipped(f, async (flow, id) => {
			q7 = id;
			for (const { page } of answering) { await f.go(page, url(flow, q7)); await visibleFigure(page); }
		}, async () => {
			for (const [i, { page, errors }] of answering.entries()) {
				await answered(page);
				await f.shot('answered', page, themes[i]!, { errors, check: answered });
			}
		});
	} catch (error) { f.report('answered', error); }
	finally { await Promise.all(answering.map(({ page }) => page.context().close())); }
}

async function historyCases(f: Fixture) {
	const shipped = await seedShipped(f);
	const finished = async (page: Page) => {
		await page.getByRole('heading', { name: /^Round 1 · \d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/ }).waitFor();
		await page.getByRole('heading', { name: /^Rounds 4 to 6 · / }).waitFor();
		await page.getByRole('button', { name: /Q10.*You asked a question twice · asked again/ }).waitFor();
		await page.getByRole('button', { name: /^Summary · 10 questions decided/ }).waitFor();
		if (await button(page, /^(Earlier|Later) in this Stage/).count()) throw Error('A finished Stage encloses its history in Earlier or Later');
	};
	await f.view('finished', 1100, url(shipped, shipped.stage), finished, { check: async page => {
		await finished(page);
		if (await page.getByRole('link', { name: /waiting in other tasks/ }).count()) throw Error('A finished Stage shows an other-tasks pill');
	} });
	const legacyTitle = 'Build the OpenPencil integration as Shape C: Utility skills plus a spec-carried design handoff?';
	// The frame draws these old rows at the Stage's own column, outside any Earlier fold: a finished Stage.
	const legacy = historical(5, title, true, legacyTitle).filter(record =>
		!('id' in record && ['old-3', 'old-4'].includes(record.id!)) && !('question' in record && ['old-3', 'old-4'].includes(record.question!)))
		.map(record => 'id' in record && record.id === 'old-5' ? { ...record, description: 'Both shapes keep web-fullstack choosing UI SDK and the ui-sdk Utility owning library usage. They differ in who talks to the design tool.', options: [
			{ label: 'A. Shape C', does: 'Adds the OpenPencil Utility skill and the ui-sdk Utility; Matt skills and setup-vstack keep their text.', gains: ['Adds the OpenPencil Utility skill and the ui-sdk Utility; Matt skills and setup-vstack keep their text.'], costs: ['Each change names its design document and frames; there is no project default to find them.'], recommended: 'All three attempts and the cross-judge chose it.' },
			{ label: 'B. Shape B', does: 'Adds a Design tool section to setup-vstack and live design reads to grill, to-spec, implement, and Verify.', gains: ['Adds a Design tool section to setup-vstack and live design reads to grill, to-spec, implement, and Verify.'], costs: ['MCP and editor details spread into four Matt skills plus setup-vstack.'] },
		] } : record);
	const long = f.migrate('long-title', [...legacy, { type: 'answer', question: 'old-5', picks: ['A'] }]);
	const longCard = f.open(title);
	const recorded = f.send(longCard, round(now, ...history(4), q('long-title', legacyTitle, {
		description: 'Both shapes keep the web guide choosing UI SDK and the UI SDK Utility owning library usage. They differ in who talks to OpenPencil.',
		options: [
			option('Shape C', 'Adds the OpenPencil Utility skill and the ui-sdk Utility; Matt skills and setup-vstack keep their text.', 'Each change names its design document and frames; there is no project default to find them.', { recommended: 'All three attempts and the cross-judge chose it.' }),
			option('Shape B', 'Adds a Design tool section to setup-vstack and live design reads to grill, to-spec, implement, and Verify.', 'MCP and editor details spread into four Matt skills plus setup-vstack.'),
		],
		brief: { undo: 'Shape C can grow into B later', evidence_checked: 'The three sketches and the cross-judge prefer the same ownership.' },
		today: ['Design worksheet', 'Interface guide', 'OpenPencil guide', 'Comparison sketches', 'Review record']
			.map(source => ({ text: `The ${source.toLowerCase()} records the current design.`, source })),
	})));
	const longDetail = async (page: Page) => {
		const card = page.locator(`[data-stage-card][data-reading="${recorded['long-title']}"]`);
		await card.getByRole('heading', { name: legacyTitle }).waitFor();
		await card.getByText('Shape C can grow into B later', { exact: true }).waitFor();
		await card.getByRole('button', { name: 'Why I am asking you', exact: true }).waitFor();
		await card.getByRole('button', { name: /^Sources.*5$/ }).waitFor();
		await page.getByRole('navigation', { name: 'Flow navigation' }).getByText('your answer just arrived', { exact: true }).waitFor({ state: 'hidden', timeout: 10000 });
	};
	const longPages = await Promise.all(themes.map(theme => f.openPage(theme, 1072)));
	try {
		for (const { page } of longPages) await f.go(page, url(longCard, recorded['long-title']));
		f.send(longCard, ...history(4).map(item => pick(recorded[item.ref]!)), pick(recorded['long-title']!));
		for (const [i, { page, errors }] of longPages.entries()) {
			await page.locator('[data-stage-card]').getByText('your pick', { exact: true }).waitFor();
			await f.shot('long-title', page, themes[i]!, { errors, check: longDetail });
		}
	} finally { await Promise.all(longPages.map(({ page }) => page.context().close())); }
	const clippedTitle = async (page: Page) => {
		const row = page.locator('#old-5-fold-toggle');
		await row.waitFor();
		if (!await row.locator('.fold-label').evaluate(el => getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth)) throw Error('Long legacy title did not truncate in its row');
	};
	await f.view('long-title-history', 1072, url(long, long.stage), async page => {
		await clippedTitle(page);
	}, { check: clippedTitle });
	const focused = async (page: Page) => {
		const row = page.locator('#old-2-fold-toggle');
		const focus = await row.evaluate(el => ({ active: el.matches(':focus-visible'), width: getComputedStyle(el).outlineWidth }));
		if (!focus.active || focus.width !== '2px') throw Error('Keyboard focus is not a 2 px ring on the row');
	};
	await f.view('focus', 1072, url(long, 'old-5'), async page => {
		const row = page.locator('#old-2-fold-toggle');
		const before = await row.boundingBox();
		await row.focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
		await focused(page);
		if ((await row.boundingBox())?.height !== before?.height) throw Error('Keyboard focus changed the row height');
	}, { check: focused });
	const currentFlow = f.open(title);
	const currentTitles = ['Move the reader to UI SDK now?', 'Style UI SDK with our own colours only?', handoff];
	const currentIds = f.send(currentFlow, round(now, ...currentTitles.map((text, i) => q(`row-${i}`, text))));
	f.send(currentFlow, ...currentTitles.map((_, i) => pick(currentIds[`row-${i}`]!)));
	f.finish(currentFlow);
	const currentId = currentIds['row-2']!;
	const currentRow = (page: Page) => page.locator(`#${currentId}-fold-toggle`);
	const currentReady = async (page: Page) => {
		const row = currentRow(page).and(page.getByRole('button', { name: /approved OpenPencil copy.*You: approved copy/ }));
		await row.and(page.locator('[aria-current="location"][aria-expanded="false"]')).waitFor();
	};
	await f.view('current', 1072, url(currentFlow, currentId), async page => {
		const row = currentRow(page);
		await row.waitFor();
		if (await row.getAttribute('aria-expanded') === 'true') await row.click();
		await currentReady(page);
	}, { check: currentReady });

	// One small Flow per answer state, so each example keeps the frame's question number and title.
	const openedRow = async (page: Page, id: string) => {
		await unfoldIfPresent(page, /^Earlier in this Stage/);
		await page.locator(`#${id}-fold-toggle`).click();
	};
	const rowOpen = (id: string) => (page: Page) => page.locator(`#${id}-fold-toggle[aria-expanded=true]`).waitFor();
	const example = (n: number, exampleTitle: string, extra: Record<string, unknown> = {}, before: object[] = []) => {
		const flow = f.open(title);
		const fill = numbered.slice(0, n - 1).map((t, i) => q(`filler-${i + 1}`, t));
		const ids = f.send(flow, ...before, round(now, ...fill, q('example', exampleTitle, extra)));
		if (fill.length) f.send(flow, ...fill.map(item => pick(ids[item.ref]!)));
		return { flow, ids, id: ids.example! };
	};
	const show = async (name: string, flow: Receipt, id: string, card?: string) => {
		await f.view(name, 1132, url(flow, card ?? flow.stage), page => openedRow(page, id), { check: rowOpen(id) });
	};
	const waitingCard = (flow: Receipt) => f.send(flow, round(now, q('next', 'What should the reader inspect next?'))).next!;
	const later = { options: [option('Move now', 'The reader matches the recommendation.', 'Seven controls to rewrite now.'), option('Keep the old controls', 'Nothing changes.', 'The reader and the recommendation disagree.', { as_today: true }), option('Move after UI SDK leaves beta', 'This work stays small.', 'The move waits for the beta to end.')] };
	const pickFlow = example(1, numbered[0]!, later);
	f.send(pickFlow.flow, pick(pickFlow.id, 'C', 'keep the font'));
	await show('pick', pickFlow.flow, pickFlow.id, waitingCard(pickFlow.flow));
	const readingFlow = example(6, 'Where is the agreed design kept?', { options: [option('Git', 'The design sits beside the code.', 'Large files bloat the repository.', { as_today: true }), option('Git and PikPak', 'Two copies survive one loss.', 'Two copies can drift.'), option('PikPak only', 'One copy, outside the repository.', 'PikPak needs tokens.')] });
	f.send(readingFlow.flow, words(readingFlow.id, 'i believe we use pikpak to save as the openPencil skill said', { outcome: 'resolved', decision: 'Keep the agreed design in PikPak.', basis: 'You named PikPak and no other place.', maps_to: 'C' }));
	await show('reading', readingFlow.flow, readingFlow.id, waitingCard(readingFlow.flow));
	const ambiguous = example(3, 'Draw the design at which width?');
	f.send(ambiguous.flow, words(ambiguous.id, "you need to understand my setup first, the width won't be much", { outcome: 'ambiguous', unresolved: 'the same question, redrawn for an 880 px pane.' }));
	await show('ambiguous', ambiguous.flow, ambiguous.id, waitingCard(ambiguous.flow));
	const wordsFlow = example(4, agentTitle, { options: access, description: accessLead });
	f.send(wordsFlow.flow, words(wordsFlow.id, firstWords, { outcome: 'question', unresolved: 'the same question, after a reply that explains it.' }));
	await show('words', wordsFlow.flow, wordsFlow.id, waitingCard(wordsFlow.flow));
	for (const state of ['cancelled', 'timed-out', 'empty', 'headless']) {
		const flow = example(5, 'Save the design file now?');
		f.send(flow.flow, nonAnswer(flow.id, state));
		await show(state, flow.flow, flow.id, waitingCard(flow.flow));
	}
	const askedAgain = example(2, "Keep the agreed design in the project's Git?");
	f.send(askedAgain.flow, words(askedAgain.id, 'can we store it somewhere else, like R2 or PikPak?', { outcome: 'question', unresolved: 'Check other places.' }));
	const again = f.send(askedAgain.flow, round(now, q('again', 'Where is the agreed design kept?', { again: askedAgain.id, brief: { asked_again_because: 'The earlier question asked about other places.' } }))).again!;
	await show('asked-again', askedAgain.flow, askedAgain.id, again);
	const retired = example(8, 'Name the design skill after OpenPencil?');
	f.send(retired.flow, { kind: 'stage', state: 'finished', retire: [{ question: retired.id, reason: 'The skill was dropped from this work, so the name no longer matters.' }] });
	await show('retired', retired.flow, retired.id);
	const corrected = example(9, 'Call the agreed design a Design baseline?');
	const prev = f.send(corrected.flow, { ...doc('old', 'Reply: where design files can live', 'Git stores the design beside its spec.'), summary: 'the agreed design lives in Git.' });
	f.send(corrected.flow, words(corrected.id, 'Do we need a distinct name?', { outcome: 'resolved', decision: 'Yes, use Design baseline.', basis: 'The agent read the words as yes.', maps_to: 'A' }), { kind: 'stage', state: 'finished' });
	const author = f.stage(corrected.flow, 'implement');
	const replaced = f.send(author, { ...doc('new', 'Reply: where design files can live', 'Later steps download the approved file using its id.'), summary: 'The agreed design is one saved file, kept in PikPak.' }, { kind: 'corrects', target: prev.old, replacement: 'new', reason: 'the agent read your note as PikPak.' },
		{ kind: 'reading', ref: 'new-reading', question: corrected.id, reading: { outcome: 'ambiguous', unresolved: 'A later correction withdrew that reading.' } },
		{ kind: 'corrects', target: `${corrected.id}/reading`, replacement: 'new-reading', reason: 'The agent read your words as yes. A later correction withdrew that reading.' });
	f.finish(author);
	await show('reading-corrected', corrected.flow, corrected.id);
	const notice = (name: string, text: RegExp) => (page: Page) => page.getByRole('complementary', { name }).getByText(text).first().waitFor();
	for (const [name, id, check] of [
		['corrected', prev.old!, notice('Correction notice', /Do not rely on this one/)],
		['replacement', replaced.new!, async (page: Page) => {
			await page.getByText('The agreed design is one saved file, kept in PikPak.', { exact: true }).waitFor();
			await page.getByRole('complementary', { name: 'Corrects earlier content' }).getByRole('link', { name: 'the agreed design lives in Git.', exact: true }).waitFor();
		}],
	] as const) {
		await f.view(name, 384, url(corrected.flow, id), async page => {
			await check(page);
			await page.locator(`[data-reading="${id}"]`).evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
		}, { check, keepScroll: true });
	}
	const reopened = example(7, agentTitle, { options: access, description: accessLead, reopens: 'agent-decision-2' }, [assumed(2)]);
	f.send(reopened.flow, pick(reopened.id, 'B'));
	const questionIds = [...numbered.slice(0, 6).map((_, i) => reopened.ids[`filler-${i + 1}`]!), reopened.id];
	f.send(reopened.flow, { kind: 'close', decisions: questionIds.map((question, i) => ({ question, text: i === 6 ? 'Every new screen built with the UI guide gets agent access.' : SHIPPED_DECISIONS[i]! })) }, { kind: 'stage', state: 'finished' });
	await show('reopened', reopened.flow, reopened.id);
}

// The later Overview: five tickets, ten decided questions, a blocker question and four changes since the first visit.
async function laterFlow(f: Fixture) {
	const grill = f.open(title);
	const picks = f.send(grill, ...[1, 2, 3].map(assumed)); f.finish(grill);
	for (const skill of ['to-spec', 'to-tickets']) f.finish(f.stage(grill, skill));
	const late = f.stage(grill, 'implement-spec');
	const titles = ['Write the spec', 'Cut the tickets', 'Build the design skill', 'Run the real PikPak test', 'Update the docs'];
	const status = 'The spec is written and cut into five tickets. Three are built.';
	const tickets = ['UI SDK recipe', 'Design skill', 'PikPak storage', 'Real PikPak test', 'Docs'];
	const decided = history(10).map(item => item.ref === 'history-7' ? { ...item, reopens: picks['agent-decision-2'] } : item);
	const proof = f.send(late, round(status, ...decided), ...decided.map(item => pick(item.ref)),
		...titles.map((title, i) => ({ kind: 'task', ref: `work-item-${i}`, title, ...(i < 3 ? { state: 'done', evidence: ['The fixture marks this task checked.'] } : {}) })),
		{ kind: 'blocker', ref: 'wait', text: 'waiting for your answer to Q11', tasks: ['work-item-3'] }, { kind: 'end-state', requested: 'shipped' }, { kind: 'check', name: 'e2e', outcome: 'pending' }, doc('reply', 'Reply · what agent access means'),
		{ kind: 'wayfinder', tickets: tickets.map((title, i) => ({ id: `${i + 1}`, title, url: `https://example.test/tickets/${i + 1}`, blockers: [[], ['1'], [], ['2', '3'], ['4']][i], state: i < 3 ? 'resolved' : i === 3 ? 'blocked' : 'frontier' })) });
	f.send(late, round(status, q('test', 'Run the real PikPak test? It needs two tokens from you.', { clears: proof.wait })));
	const change = () => f.send(late, { ...doc('reply2', 'Reply · what agent access means'), revises: proof.reply },
		topic('bridge', 'agent bridge'), doc('result', 'Result · ways to reach PikPak, compared'), doc('fourth', 'Reply · next steps'));
	return { late, change };
}

const firstVisit = async (f: Fixture, pages: { page: Page }[], target: string) => {
	for (const { page } of pages) { await f.go(page, target); await page.getByText('First visit in this browser', { exact: false }).waitFor(); await page.goto('about:blank'); }
};

async function overview(f: Fixture) {
	const early = historical(7, title, false, agentTitle).filter(record =>
		!('id' in record && ['old-3', 'old-4', 'old-7'].includes(record.id!)) &&
		!('question' in record && ['old-3', 'old-4', 'old-6'].includes(record.question!)));
	const general = f.migrate('overview-return', early);
	const first = f.send(general, words('old-6', 'Only PikPak.', { outcome: 'resolved', decision: 'PikPak', basis: 'You named only PikPak.' }), ...[1, 2, 3].map(assumed), doc('reply', 'Reply · what agent access means'), round(now, q('first-wait', agentTitle)));
	const pages = await Promise.all(themes.map(theme => f.openPage(theme, 1100)));
	try {
		await firstVisit(f, pages, url(general));
		f.send(general, round(now, q('eight', themeTitle)), { ...doc('reply2', 'Reply · what agent access means', 'The agent can read and operate the controls.'), revises: first.reply }, topic('bridge', 'agent bridge'));
		for (const [i, { page, errors }] of pages.entries()) {
			await f.go(page, url(general));
			const changed = page.getByRole('heading', { name: 'Changed since you last looked · 2' });
			await changed.waitFor();
			await f.shot('return', page, themes[i]!, { errors, check: async () => {
				await changed.waitFor();
				await button(page, /^Reply · what agent access means.*revised/).and(page.locator('[aria-expanded=false]')).waitFor();
				await button(page, /^Topic note · agent bridge.*new/).and(page.locator('[aria-expanded=false]')).waitFor();
			} });
		}
	} finally { await Promise.all(pages.map(({ page }) => page.context().close())); }
	f.newProject('shipped');
	const old = await seedShipped(f);
	const decidedHeading = (page: Page) => page.getByRole('heading', { name: 'Decided · 22 questions, 16 agent decisions' }).waitFor();
	await f.view('old', 1100, url(old), async page => {
		await page.reload(); await decidedHeading(page);
		await unfold(page, /^Grill with docs · 10 questions/);
	}, { check: async page => { await decidedHeading(page); await expanded(page, /^Grill with docs · 10 questions/); } });

	const project = f.newProject('observations');
	const git = (...args: string[]) => {
		const r = Bun.spawnSync(['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args], { cwd: project, stdout: 'pipe', stderr: 'pipe' });
		if (r.exitCode) throw Error(`git ${args.join(' ')}: ${r.stderr}`);
	};
	f.file('README.md', 'Reader fixture\n'); git('checkout', '-q', '-b', 'flow-page-ui'); git('add', 'README.md'); git('commit', '-q', '-m', 'Fixture commit');
	f.file('README.md', 'Reader fixture, edited\n');
	const seenAt = new Date(Date.now() - 120_000).toISOString();
	const pending = Promise.withResolvers<void>();
	const provider = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: async req => {
		const path = new URL(req.url).pathname;
		if (path === '/pending') await pending.promise;
		if (path === '/unreadable') return new Response('Adapter unavailable', { status: 503 });
		return Response.json({ observed_at: seenAt, records: path === '/prs' ? [{ name: '#612 UI SDK recipe', state: 'open' }] : [{ name: 'reader tests', state: 'passed' }, { name: 'lint', state: 'failed' }] });
	} });
	try {
		const config = join(project, 'docs/vstack'); mkdirSync(config, { recursive: true });
		for (const [kind, path] of [['code-host', 'prs'], ['ci', 'ci']]) writeFileSync(join(config, `${kind}.md`), `- Flow observation: ${JSON.stringify({ adapter: 'http-json', url: `${provider.url.origin}/${path}`, poll_seconds: 1, stale_after_seconds: 600 })}\n`);
		const { late, change } = await laterFlow(f);
		const pages = await Promise.all(themes.map(theme => f.openPage(theme, 1320)));
		try {
			await firstVisit(f, pages, url(late));
			change();
			for (const [i, { page, errors }] of pages.entries()) {
				await f.go(page, url(late)); await unfold(page, /^Progress /); await unfold(page, /^3 decisions the agent made/);
				const ready = async (page: Page) => {
					const list = page.getByRole('list', { name: 'Pull requests and checks', exact: true });
					await list.getByRole('listitem').filter({ hasText: /reader tests.*passed/ }).waitFor();
					await list.getByRole('listitem').filter({ hasText: /e2e.*pending · reported by the agent/ }).waitFor();
					await list.getByText(/Git · flow-page-ui at /).waitFor();
					if (await list.getByText('stale', { exact: true }).count()) throw Error('Current Progress capture has stale observations');
					await page.getByRole('figure').getByRole('img').locator('svg').waitFor();
					await button(page, /^Topic note · agent bridge.*new/).waitFor();
					const wait = button(page, /^Q11.*Run the real PikPak test/);
					if (/\bnew\b/.test(await wait.innerText())) throw Error('The already seen question is marked new');
					await expanded(page, /^Progress /); await expanded(page, /^3 decisions the agent made/);
				};
				await ready(page);
				await f.shot('expanded', page, themes[i]!, { errors, check: ready });
				for (const [name, label] of [['open-wait', /Q11.*Run the real PikPak test/], ['more-changes', '1 more'], ['more-decisions', '9 more questions']] as const) {
					const control = button(page, label).first(); await control.click();
					await f.shot(name, page, themes[i]!, { errors, check: () => control.and(page.locator('[aria-expanded=true]')).waitFor() });
					await control.click();
				}
			}
		} finally { await Promise.all(pages.map(({ page }) => page.context().close())); }
		for (const [key, path, status] of [['not-seen', 'pending', 'not seen yet'], ['not-set-up', '', 'not set up'], ['unreadable', 'unreadable', 'could not be read']] as const) {
			const source = f.newProject(`observation-${key}`);
			if (path) {
				const config = join(source, 'docs/vstack'); mkdirSync(config, { recursive: true });
				writeFileSync(join(config, 'ci.md'), `- Flow observation: ${JSON.stringify({ adapter: 'http-json', url: `${provider.url.origin}/${path}`, poll_seconds: 0.1 })}\n`);
			}
			const flow = f.open(title, 'implement-spec');
			f.send(flow, { kind: 'task', title: 'Update the docs' });
			const check = progressState('Delivery observations and reports', `CI ${status}`);
			await f.view(`progress-${key}`, 1320, url(flow), page => unfold(page, /^Progress /), { check });
		}
		f.newProject('progress-thread');
		for (const [value, label] of [['active', 'active'], ['skipped', 'skipped'], ['inapplicable', 'does not apply']] as const) {
			const flow = f.open(`Update docs: ${label}`, 'implement-spec');
			f.send(flow, { kind: 'task', title: 'Update the docs', state: value, ...(value === 'active' ? {} : { reason: 'The fixture does not need a docs update.' }) });
			const check = progressState('Authored progress', `Update the docs ${label}`);
			await f.view(`progress-task-${value}`, 1320, url(flow), page => unfold(page, /^Progress /), { check });
		}
	} finally { pending.resolve(); provider.stop(true); }
}

const progressState = (region: string, name: string) => async (page: Page) => {
	const row = page.getByRole('region', { name: region, exact: true }).getByRole('button', { name, exact: true });
	await row.locator('.state-dot').waitFor();
	if (!await row.locator('.fold-count').evaluate(el => Math.abs(el.getBoundingClientRect().right - el.closest('button')!.getBoundingClientRect().right) <= 1)) {
		throw Error(`Progress state is not at the right edge: ${name}`);
	}
};

const openMenu = (name: string, key?: string) => async (page: Page) => {
	if (key) await page.keyboard.press(key); else await button(page, name).click();
	const panel = page.getByRole('dialog', { name, exact: true }); await panel.waitFor();
	if (key) {
		await page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' });
		if (!(await button(page, name).evaluate(el => document.activeElement === el))) throw Error(`${name} did not restore focus`);
		await button(page, name).click(); await panel.waitFor();
	}
};
const menuOpen = (name: string) => (page: Page) => page.getByRole('dialog', { name, exact: true }).waitFor();

async function menus(f: Fixture) {
	// Contents and Stages at 1100 px: one waiting grill, one working Stage, eleven finished Stages without a ticket.
	const { flow, r } = await seedNative(f, false);
	const working = f.stage(flow, 'compare-attempts');
	f.send(working, doc('design-output', 'Compare three routes'), ...['Controls', 'Design', 'Files', 'Fonts'].map(text => topic(text.toLowerCase(), text)));
	const prototype = f.stage(flow, 'prototype');
	const protoIds = f.send(prototype, round('The prototype answered its three questions.', ...[1, 2, 3].map(n => q(`proto-${n}`, `Keep prototype choice ${n}?`))));
	f.send(prototype, ...[1, 2, 3].map(n => pick(protoIds[`proto-${n}`]!))); f.finish(prototype);
	const domain = f.stage(flow, 'domain-modeling');
	const term = f.send(domain, round(now, q('terms', 'Name the agreed design and its saved copy?', { terms: [{ term: 'Design baseline', text: 'The agreed design, saved as one file.' }, { term: 'Approved copy', text: 'The saved file that later steps read.' }] }))).terms!;
	f.send(domain, { kind: 'stage', state: 'finished', retire: [{ question: term, reason: 'The glossary records both terms.' }] });
	for (const skill of ['to-spec', 'to-tickets', 'implement-spec', 'verify', 'explain', 'diagnosing-bugs', 'tdd', 'research', 'code-review']) {
		const done = f.stage(flow, skill); f.send(done, doc('output', `Output of ${skill}`)); f.finish(done);
	}
	const current = url(flow, r.current);
	const accessFigure = (page: Page) => page.getByRole('img', { name: accessCaption }).locator('svg').waitFor();
	const filledMenu = async (page: Page, name: string) => {
		const selected = page.getByRole('dialog', { name, exact: true }).locator('[aria-current="location"], [aria-current="page"]');
		await selected.waitFor();
		if (await selected.evaluate(el => el.matches(':focus-visible'))) throw Error(`${name} pointer capture has a keyboard focus ring`);
		await page.getByText(now, { exact: true }).filter({ visible: true }).waitFor();
		if (name === 'Contents') await page.getByRole('dialog', { name }).getByRole('link', { name: 'Background', exact: true }).waitFor();
	};
	await f.view('contents', 1100, current, async page => { await accessFigure(page); await openMenu('Contents')(page); }, { check: page => filledMenu(page, 'Contents') });
	await f.view('stages', 1100, current, async page => { await accessFigure(page); await openMenu('Stages')(page); }, { check: async page => {
		const panel = page.getByRole('dialog', { name: 'Stages', exact: true });
		await filledMenu(page, 'Stages');
		await panel.getByText('9 more', { exact: true }).waitFor();
		await panel.getByText('active now', { exact: true }).waitFor();
	} });

	// The editorial menus: a #612 ticket group, a Stage that continues another, a not-started Stage, a crumb and a reopened Flow.
	const editorial = f.migrate('editorial-menus', [{ type: 'page', id: 'page', title, crumb: 'vstack · reader rewrite' }, { type: 'stage', id: 'grill', skill: 'grill-with-docs', state: 'in-progress', order: 1 }, { type: 'stage', id: 'open-pr', skill: 'open-pr', state: 'not-started', order: 2 }]);
	f.send(editorial, ...['Controls', 'Design', 'Files', 'Fonts'].map(text => topic(text.toLowerCase(), text)));
	const spec = f.stage(editorial, 'to-spec', '--ticket', '612'); f.send(spec, doc('spec', 'Spec: UI SDK recipe')); f.finish(spec);
	const respec = f.stage(editorial, 'to-spec', '--ticket', '612', '--parent', spec.stage); f.finish(respec);
	const tickets = f.stage(editorial, 'to-tickets', '--ticket', '612');
	f.send(tickets, ...Array.from({ length: 8 }, (_, i) => doc(`ticket-${i + 1}`, `Ticket ${i + 1}`)), { kind: 'wayfinder', tickets: [{ id: '612', title: 'UI SDK recipe', url: 'https://example.test/tickets/612', blockers: [], state: 'resolved' }] }); f.finish(tickets);
	const build = f.stage(editorial, 'implement-spec', '--ticket', '612');
	const buildIds = f.send(build, round('Nine choices are settled.', ...Array.from({ length: 9 }, (_, i) => q(`build-${i + 1}`, `Keep build choice ${i + 1}?`))));
	f.send(build, ...Array.from({ length: 9 }, (_, i) => pick(buildIds[`build-${i + 1}`]!))); f.finish(build);
	const sketch = f.stage(editorial, 'prototype');
	const sketchIds = f.send(sketch, round('The prototype answered its three questions.', ...[1, 2, 3].map(n => q(`proto-${n}`, `Keep prototype choice ${n}?`))));
	f.send(sketch, ...[1, 2, 3].map(n => pick(sketchIds[`proto-${n}`]!))); f.finish(sketch);
	const glossary = f.stage(editorial, 'domain-modeling');
	const glossaryTerm = f.send(glossary, round('Two terms are recorded.', q('terms', 'Name the agreed design and its saved copy?', { terms: [{ term: 'Design baseline', text: 'The agreed design, saved as one file.' }, { term: 'Approved copy', text: 'The saved file that later steps read.' }] }))).terms!;
	f.send(glossary, { kind: 'stage', state: 'finished', retire: [{ question: glossaryTerm, reason: 'The glossary records both terms.' }] });
	f.stage(editorial, 'compare-attempts');
	const waiting = f.send(editorial, round(now, q('access', agentTitle), q('theme', themeTitle)));
	for (let i = 0, receipt = f.cli(['submit', '--flow', editorial.flow, '--stage', editorial.stage], [{ kind: 'wayfinder', tickets: [] }]); receipt.revision < 24 && i < 30; i++) {
		receipt = f.cli(['submit', '--flow', editorial.flow, '--stage', editorial.stage], [{ kind: 'wayfinder', tickets: [] }]);
	}
	const editorialCurrent = url(editorial, waiting.access);
	await f.view('editorial-stages', 988, editorialCurrent, openMenu('Stages'), { check: async page => {
		const panel = page.getByRole('dialog', { name: 'Stages', exact: true });
		for (const text of ['Finished · #612 UI SDK recipe', 'Finished · no ticket', 'continues To spec']) await panel.getByText(text, { exact: true }).waitFor();
		await panel.getByText(/^open.?pr$/i).waitFor();
	} });
	await f.view('reader', 988, url(editorial), openMenu('Reader'), { check: async page => {
		const panel = page.getByRole('dialog', { name: 'Reader', exact: true });
		await panel.getByText(/^Revision \d+/).waitFor();
		await panel.getByText('vstack · reader rewrite', { exact: false }).waitFor();
	} });
	await f.view('narrow', 988, editorialCurrent, async page => {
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
	}, { width: 400, check: async page => {
		if (await page.getByRole('dialog').count()) throw Error('A menu is still open');
		await page.getByRole('navigation', { name: 'Flow navigation' }).getByRole('button', { name: /^Needs you · (?:\d+ of )?2$/ }).waitFor();
	}, afterShot: async page => {
		await page.getByRole('navigation', { name: 'Flow navigation' }).getByRole('link', { name: 'All tasks', exact: true }).click();
		await page.getByRole('heading', { name: 'All tasks', exact: true }).waitFor();
	} });

	// Overview Contents counts four changes, so it needs a first visit in the same browser.
	const { late, change } = await laterFlow(f);
	const pages = await Promise.all(themes.map(theme => f.openPage(theme, 988)));
	try {
		await firstVisit(f, pages, url(late));
		change();
		for (const [i, { page, errors }] of pages.entries()) {
			await f.go(page, url(late));
			await page.getByRole('heading', { name: 'Changed since you last looked · 4' }).waitFor();
			await openMenu('Contents')(page);
			await f.shot('editorial-contents', page, themes[i]!, { errors, check: async page => {
				await menuOpen('Contents')(page);
				const menu = page.getByRole('dialog', { name: 'Contents', exact: true });
				if (await menu.getByRole('link', { name: /Q11|Run the real PikPak test/ }).count()) throw Error('Overview Contents lists a question outside its section');
				await page.getByRole('dialog', { name: 'Contents', exact: true }).getByText('Changed since you last looked', { exact: true }).waitFor();
			} });
		}
	} catch (error) { f.report('editorial-contents', error); }
	finally { await Promise.all(pages.map(({ page }) => page.context().close())); }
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
	const needs = (page: Page) => page.getByRole('region', { name: 'Needs you · 5 in 4 tasks · oldest first' }).waitFor();
	await f.view('list', 1100, list, needs, { check: needs });
	const openTask = (page: Page) => page.getByRole('link', { name: 'Open the task' }).first().waitFor();
	const quietRemainder = (page: Page) => button(page, '3 more').waitFor();
	await f.view('open-wait', 860, list, async page => { await button(page, title).click(); await page.mouse.move(0, 0); await openTask(page); }, { check: async page => { await openTask(page); await quietRemainder(page); } });
	const lastSeen = (page: Page) => page.getByText('Last activity', { exact: true }).waitFor();
	await f.view('stalled', 860, list, async page => { await button(page, 'Update upstreams').click(); await page.mouse.move(0, 0); await lastSeen(page); }, { check: async page => {
		await lastSeen(page); await quietRemainder(page);
		if (await button(page, 'Update upstreams').evaluate(el => el.matches(':focus-visible'))) throw Error('Pointer-opened stalled row has a keyboard focus ring');
	} });
	const opened = (page: Page) => button(page, 'Old workspace report').waitFor();
	await f.view('more', 860, list, async page => { await button(page, title).click(); await button(page, '3 more').click(); await opened(page); }, { check: opened });
	f.newProject('draft');
	const draft = f.open(title);
	f.send(draft, round('Every decision is made. A first draft of the spec is out.', q('decision', 'Keep the approved plan?')), pick('decision'), { kind: 'stage', state: 'finished' });
	const specStage = f.stage(draft, 'to-spec');
	const caption = 'How the design reaches later steps';
	const result = { kind: 'result', ref: 'spec', shape: 'document', title: 'Spec: UI SDK controls and the OpenPencil design handoff',
		summary: 'vstack recommends UI SDK for controls. Designs are agreed in OpenPencil and handed to implementation as a saved file.',
		sections: [...['What changes for people using vstack', 'What stays the same', 'How we will know it works'].map(heading => ({ heading, blocks: [{ prose: 'Later steps use the agreed saved file.' }] })),
			{ heading: 'Decisions behind this spec', blocks: [{ list: Array.from({ length: 8 }, (_, i) => `Decision ${i + 1} from the grill.`) }] }],
		sources: ['The approved UI guide', 'The design worksheet', 'The prototype screenshots', 'The verify notes'], attachments: ['draft-graph'] };
	const seed = f.send(specStage, background, assumed(1),
		graph(f, 'draft-graph', caption, 'flowchart LR\n a[OpenPencil] --> b["one skill"] --> c[("approved copy")] --> d["later steps"]\n class a external\n class b changed\n class c store\n'), result);
	const other = f.open('Other release decisions'); f.send(other, round('Three items are ready.', ...history(3)));
	const draftReady = async (page: Page) => {
		await page.getByRole('link', { name: '3 waiting in other tasks', exact: true }).waitFor();
		await page.getByRole('img', { name: caption }).locator('svg').waitFor();
	};
	await f.view('draft', 1100, url(specStage, seed.spec), draftReady, { check: draftReady });
	f.newProject('quiet-only');
	const quiet = f.open('Quiet release', 'implement'); f.finish(quiet);
	const nothing = (page: Page) => page.getByText('Nothing is waiting on you. No agents are working.', { exact: true }).waitFor();
	await f.view('empty', 860, await f.tasksURL(quiet), nothing, { check: nothing });
}

export async function stages(f: Fixture, group: string) {
	const run = { questions, history: historyCases, overview, menus, tasks }[group];
	if (!run) throw Error(`Unknown Stage capture group ${group}`);
	await run(f);
}
