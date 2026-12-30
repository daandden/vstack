import type { Page } from 'playwright-core';
import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { moveTo, over } from './flow-reader-menus.ts';

const tracker = (revision: string) => ({ tracker: '[#616 on GitHub](https://github.com/daandden/vstack/issues/616)', revision });
const prose = (...paragraphs: string[]) => ({ prose: paragraphs.join('\n\n') });
const steps = 'How a design gets from you to the build';
const headings = [
	{ heading: 'What is wrong today', blocks: [prose(
		'Agents build pages from copied shadcn-vue components, and every app keeps its own copy. You want UI SDK instead: about 50 ready behaviours, such as popups and selection, without a fixed look.',
		'You also design in OpenPencil. Nothing records which version of a design you agreed to, and the final check cannot open it without the app on your Mac.',
	)] },
	{ heading: 'What we build', blocks: [{ list: [
		'**UI SDK becomes the first choice** for controls, styled with UnoCSS. Apps that already have good controls keep them.',
		'**The skill `ui-sdk`** comes with vstack and teaches agents to use the library.',
		'**The new skill `open-pencil`** designs with you and keeps the file you agreed to in your PikPak.',
		'**Matt’s skills and this Flow page** stay as they are.',
	] }] },
	{ heading: 'What you can do with it', blocks: [prose('38 points. The ones you will notice first:'), { list: [
		'Ask which library fits, and get one answer with a short reason.',
		'Ask an agent to design a screen in OpenPencil. It works only on the page and frames you name.',
		'Agree to a design, and the build is held to exactly that file.',
		'Upload the same design twice, and PikPak still holds one copy.',
		...Array.from({ length: 34 }, (_, i) => `Sample point ${i + 5}.`),
	] }] },
	{ heading: steps, blocks: [
		prose('1. You agree to the design you see. The agent does not save it again.', '2. The agent takes the fingerprint of the file and uploads it under that name:'),
		{ code: 'pikpak upload "$upload_fig" -p "$folder_id" -n "$sha256.fig"', source: 'open-pencil/SKILL.md' },
		prose('3. The spec notes the file, its fingerprint, and the frames you agreed to.', '4. The build and the check download that file and compare the fingerprint. If it is different, they stop.'),
	] },
	{ heading: 'What was rejected, and why', blocks: [{ table: { columns: ['Idea', 'Why not'], rows: [
		['Design steps in every skill', 'Matt’s skills would have to know OpenPencil.'],
		['Only pictures of the design', 'A picture does not hold the parts and sizes of the design.'],
		['rclone', 'OpenPencil could not save through it.'],
		['UI SDK’s own style file', 'Your apps would have two ways to style.'],
	].map(cells => ({ cells })) } }] },
	{ heading: 'How it is tested', blocks: [{ list: [
		'**In two new apps,** one with Nuxt and one with Vite: a list and a switch, with keyboard, focus and forms.',
		'**With your real PikPak:** upload once, upload again, and a wrong file that must be refused.',
		'**Without the OpenPencil app:** another agent downloads the design and draws it.',
	] }, prose('**Not tested:** very large files, a full PikPak, and an expired key.')] },
	{ heading: 'Not in this work', blocks: [{ list: [
		'Moving this Flow page to UI SDK. That gets its own spec.', 'Installing or setting up OpenPencil for you.', 'Keeping your open designs in PikPak. Only agreed files go there.',
	] }] },
];
const title = 'UI SDK for web pages, OpenPencil for designs';
const read = 'Read the whole spec';

/** Three versions of one spec, with the second one open. */
const corrected: ScreenFixture = f => {
	const flow = f.open('UI SDK and OpenPencil', 'implement-spec', 'agents build web pages with UI SDK and hand over designs from OpenPencil.', 'The build goes on with the corrected spec.');
	const spec = (extra: object) => ({ kind: 'result', shape: 'document', label: 'Spec', title, sections: headings, ...extra });
	const { first } = f.send(flow, spec({ ref: 'first', canonical: tracker('2026-11-26T03:11:00Z') }));
	f.send(flow, spec({ revises: first, canonical: tracker('2026-11-26T03:12:00Z'), change: {
		added: 'after an upload, the file is downloaded and compared before it counts.', why: 'a file with the right name in PikPak could still have the wrong content.',
	} }));
	f.send(flow, spec({ revises: first, canonical: tracker('2026-11-26T13:44:00Z'), change: {
		title: 'The build uses the exact file you approved',
		what: 'the agent no longer saves the design after you agree. If it has to be saved again, the agent asks you again.',
		why: 'OpenPencil writes a slightly different file each time, even when nothing changed. vstack recognises the file by its fingerprint, a short code that changes with the file. After a save the code was different, so the agreed file could no longer be found.',
		location: 'spec, step “hand over the design”',
		diff: '@@ -1 +1,2 @@\n-Save the document, then record its fingerprint.\n+Record the fingerprint of the file you agreed to. Do not save again.\n+A later save needs your agreement again.',
	} }));
	editStoredFlow(f.home, flow.flow, state => {
		[...state.history, ...state.results].forEach((version, i) => { version.captured = `2026-11-26T${['03:11', '03:12', '13:44'][i]}:00Z`; });
	});
	return {
		url: `${flow.live.url}#${flow.stage}`,
		async act(page) {
			await page.getByRole('button', { name: 'Second version', exact: true }).click();
			await page.getByRole('heading', { name: 'The build uses the exact file you approved', exact: true }).click();
			await page.keyboard.press('Home');
		},
		async check(page) {
			await page.getByRole('heading', { name: 'The build uses the exact file you approved', exact: true }).waitFor();
			await page.getByRole('link', { name: read, exact: true }).waitFor();
			await page.getByRole('button', { name: 'Second version', exact: true, expanded: true }).waitFor();
			await page.waitForFunction(() => scrollY === 0);
		},
	};
};

const whole: ScreenFixture = f => {
	const view = corrected(f);
	return {
		...view,
		async act(page) { await page.getByRole('link', { name: read, exact: true }).click(); },
		async check(page) {
			await page.getByRole('heading', { name: title, exact: true }).waitFor();
			await page.getByRole('link', { name: '← back to what changed' }).waitFor();
			await page.getByRole('button', { name: 'Show the other 34 points', expanded: false }).waitFor();
			await page.waitForFunction(() => scrollY === 0);
		},
	};
};

const contents = over(whole, { name: 'Contents', row: steps, async open(page: Page) {
	await page.keyboard.press('g');
	await page.getByRole('dialog', { name: 'Contents', exact: true }).waitFor();
	await moveTo(page, new RegExp(`^${steps}`), 'link');
} });

const cause: ScreenFixture = f => {
	const flow = f.open('Missing question pop-ups', 'diagnosing-bugs', 'a question never opens without its page link.');
	const caption = 'What happens before and after the omp update';
	f.file('break.mmd', `flowchart TD
  subgraph before[omp 19.2]
    a["omp opens a question"] --> b["vstack’s own \`formDialog\` runs and notices"] --> c["Link card shows, page jumps"]
  end
  subgraph after[omp 19.3]
    d["omp opens a question"] --> e["vstack finds no \`formDialog\` to replace"]:::bad --> f["Nothing shows"]:::bad
  end`);
	const heading = 'Questions open without their link since omp 19.3';
	const link = (text: string) => `[${text}](https://example.org/${text.replaceAll(/[ :#]/g, '-')})`;
	const { cause } = f.send(flow,
		{ kind: 'status', verdict: 'Cause found: two separate breaks.', sentence: 'The agent asks you next how to repair them.' },
		{ kind: 'attachment', ref: 'break', type: 'mermaid', caption, origin: 'omp source audit', path: 'break.mmd' },
		{ kind: 'result', ref: 'cause', shape: 'document', label: 'Cause', title: heading,
			summary: 'You see no link card, and an open Flow page does not jump to the question. Two separate changes cause this.\n\nThe link card and the jump to the question both start when omp opens its question window. After the update to omp 19.3.0, vstack no longer notices that window. A second plugin, omp-tools, hides it in another way.\n\n`formDialog` is the omp function that opens the question window. vstack put its own version in its place, and that is how it noticed every question.',
			sections: [
				{ heading: 'Break 1: omp changed how plugins see the window', blocks: [
					{ figure: 'break' },
					prose(`omp now gives each plugin its own copy of the window functions. vstack looks for \`formDialog\` on that copy, finds nothing, and gives up without an error. ${link('vstack.ts:307')} · ${link('omp runner.ts')}`),
					{ code: 'omp 19.2.1: formDialog = function\nomp 19.3.0: formDialog = undefined' },
				] },
				{ heading: 'Break 2: omp-tools draws its own question card', blocks: [prose(`Since 26 Nov, omp-tools shows questions in its own card. That card never uses \`formDialog\`, so vstack cannot notice it on any version of omp. ${link('ask.ts:22')} Issue ${link('#629')} already asks for a signal between the two.`)] },
				{ heading: 'Why no test caught it', blocks: [prose(`The tests hand vstack a window with \`formDialog\` already on it, as omp 19.2 did. ${link('flow-page-extension.test.ts:247')}`)] },
				{ heading: 'How sure is this', blocks: [prose('Both breaks were found by reading the code and with a small simulation. Your own report, no card above the picker, fits both.')] },
			] },
	);
	editStoredFlow(f.home, flow.flow, state => { state.results[0]!.captured = '2026-11-30T13:57:00Z'; });
	return {
		url: `${flow.live.url}#${cause}`,
		diagram: { agreed: '.canvas.dg', reader: '.decision-visual' },
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('heading', { name: heading, exact: true }).waitFor();
			await page.getByRole('img', { name: caption }).getByText('Nothing shows').waitFor();
			await page.waitForFunction(() => scrollY === 0);
		},
	};
};

export const documentFixtures = { 41: corrected, 42: whole, 43: contents, 50: cause };
