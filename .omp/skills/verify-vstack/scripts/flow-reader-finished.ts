import type { Fixture } from './flow-reader-capture.ts';
import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { doc, option, pick, q, round, words } from './flow-reader-stage-cases.ts';

const decisions = [
	['Does UI SDK replace the old components?', 'Yes, for new apps\nApps that already use the old components keep them.', 'if agents could choose between two libraries, your apps would end up mixed. [Rule: one library for each app](#assumed-1)'],
	['How does the UI SDK skill start?', 'By itself, when a task needs it'],
	['Does vstack install the OpenPencil server?', 'No, it uses the one you set up'],
	['Where is “the Flow page moves later” written down?', 'In a decision record of the repo'],
	['Which version of UI SDK is copied?', 'One fixed version, with its licence'],
	['What proves that it works?', 'Two new test apps and a test design'],
	['How does a design stay exactly the same?', 'Never overwritten, checked every time'],
	['How does the check see the design?', 'As pictures, without opening the app'],
	['Which PikPak folder is used?', 'The one you name'],
	['How are the two keys tested?', 'Check both keys separately'],
] as const;
const opening = q('move', 'Move the Flow page itself to UI SDK in this task?', {
	description: 'The Flow page uses its own copied buttons and menus. Moving it now would mean rewriting seven controls in nine places, on a library that is still in beta.',
	options: [
		{ label: 'Move it in this task', does: 'The page switches to UI SDK now.', recommended: 'Best here, because you would see the new guidance work on a page you use every day.', gains: ['Mistakes in the guidance show up before other apps use it.'], costs: ['Seven controls to rewrite and test again.', 'The page would depend on a beta.'] },
		option('Keep the old controls for good', 'No work.', 'The page and the guidance disagree forever.', { as_today: true, does: 'The page is an exception to the guidance.' }),
		option('Later, in its own spec', 'Waits for a stable version.', 'No date for the follow-up.', { does: 'Nothing changes now. A follow-up is recorded.' }),
	],
});
export const answer = (ref: string, title: string, label: string, extra = {}) => q(ref, title, {
	options: [option(label, `Settles the ${ref} choice.`, `Changing ${ref} takes more work.`)], ...extra,
});
const reply = (ref: string, title: string, summary: string) => ({ ...doc(ref, title), summary });
const key = 'How do agents reach your PikPak?';
export const retry = (again: string, asked_again_because: string) => ({ again, brief: { asked_again_because } });
export const goal = 'agents build web pages with UI SDK and hand over designs from OpenPencil.';
const summary = 'You asked for three things: use UI SDK for web pages instead of copied components, let agents design in OpenPencil, and ship the UI SDK skill with vstack.';

// The earlier release has no field for these, so its records never held them.
const LATER_FIELDS = new Set(['short_name', 'as_today', 'no_as_today']);
const earlierItem = (item: object) => JSON.parse(JSON.stringify(item, (key, value) => LATER_FIELDS.has(key) ? undefined : value)) as object;

/** The settled design Stage of the agreed screens. The earlier release asks the questions that name a skill, which today's commands refuse. */
export function settledDesign(f: Pick<Fixture, 'cli' | 'at' | 'inEarlierRelease' | 'send'>, finish: { result: string } | { answers: string }) {
	const day = (time: string) => `2026-11-${time}:00Z`;
	const ask = (time: string, ...items: object[]) => f.at(day(time), () => f.inEarlierRelease(() => f.send(flow, ...items.map(earlierItem))));
	const flow = f.at(day('25T18:00'), () => f.inEarlierRelease(() => f.cli(['open', '--skill', 'grill-with-docs', '--title', 'UI SDK and OpenPencil'])));
	const ids = ask('25T18:00', { kind: 'background', title: 'Background', summary, sources: [summary], sections: [
		{ heading: 'Before this task', body: '- Agents copied ready-made components from shadcn-vue into each app. The Flow page holds seven of them.\n- No skill knew about a design tool.' },
		{ heading: 'What UI SDK is', body: 'A library with the behaviour of about 50 controls, such as menus, dialogs and lists, but without a look. You add the look yourself. It is still in beta: 17 versions in its first month.' },
		{ heading: 'What OpenPencil is', body: 'A free desktop design app, like Figma. Agents can read and change its files. It suggests a different component library than UI SDK, so vstack’s text must say which one wins.' },
	] }, round('The UI SDK guide is ready.', opening, answer('style', 'Style UI SDK parts with UnoCSS only?', 'UnoCSS only'), answer('adapt', 'Change the copied UI SDK skill to fit vstack?', 'Adapt it'), answer('name', 'Name it `ui-sdk`?', 'ui-sdk')));
	const second = ask('25T18:10', pick(ids.move!, 'C'), pick(ids.style!), pick(ids.adapt!), pick(ids.name!), round('The design steps are next.',
		answer('steps', 'Where do the OpenPencil steps live?', 'In small skills and the spec'),
		q('store', 'Keep the design and pictures in the repo?', { description: 'A design you agree on must still exist weeks later. The agent asked whether to keep the file and its pictures in the repo.' }),
		q('agent', 'Should agent access be optional?'), answer('design', 'Name the design skill `open-pencil`?', 'open-pencil')));
	flow.live = f.cli(['show', '--flow', flow.flow]).live;
	const send = (time: string, ...items: object[]) => f.at(day(time), () => f.send(flow, ...items));
	const agreed = send('26T00:27', { kind: 'goal', text: goal }, { kind: 'status', sentence: 'Reviewing the change.' }, ...decisions.map(([decision, pick, why], i) => (
		{ kind: 'assumed', ref: `d-${i + 1}`, decision, pick, why: why ?? 'This follows the design agreement.', example: i === 0 ? 'new apps use UI SDK' : undefined })));
	const third = send('26T00:27', pick(second.steps!), pick(second.design!),
		words(second.store!, 'check what is the ideal way to store open pencil files, i see that open pencil support s3 storage, does pikpak storage works?', { outcome: 'question', unresolved: 'Compare the storage services.' }),
		reply('access', 'What the agent-ready step does', 'lets an AI agent use the app’s controls'), reply('where', 'Where design files can live', 'Git fits best, PikPak needs a bridge'),
		round('The storage comparison is ready.', q('file', 'What counts as the agreed design, and where is it kept?', {
			...retry(second.store!, 'nothing was decided, because you asked back. The agent compared the ways and asked again.'),
			description: 'Now the choice was where the exact agreed file goes, because pictures can differ from the file.',
			options: ['Repository', 'Shared bucket', 'Pictures only'].map(label => option(label, `${label} is available.`, `${label} needs storage.`)),
		}), answer('optional', 'Make the agent-ready step optional?', 'No, on every path', retry(second.agent!, 'The reply explains the access step.')), answer('baseline', 'Call the agreed file a Design baseline?', 'Design baseline'), q('reach', key)));
	const fourth = send('26T02:29', words(third.file!, 'i dont think the agree baseline is PNG export, should use the .fig file created from openPencil as agreed understanding. Also I want to use pikpak as storage', { outcome: 'resolved', basis: 'should use the .fig file', decision: 'the agreed design is the `.fig` file itself, kept in your PikPak and not in the repo.' }),
		pick(third.optional!), pick(third.baseline!), reply('tools', 'Ways to reach PikPak', 'its own tool, or rclone'), round('Compare the two tools.', q('tools-again', key, retry(third.reach!, 'The two tools needed a comparison.'))));
	const fifth = send('26T02:33', reply('compare', 'PikPak’s tool against rclone', 'PikPak’s tool keeps your login safer'), round('The comparison is ready.', answer('keys', key, 'PikPak’s tool with two keys.', retry(fourth['tools-again']!, 'The login comparison is ready.'))));
	const keys = fifth.keys!, end = { kind: 'stage', state: 'finished' };
	if ('answers' in finish) {
		// Earlier releases finished a Stage without a result. Its answers can still have a group summary.
		send('26T02:36', pick(keys), { kind: 'status', sentence: 'Reviewing the change.', answers: { through: keys, result: finish.answers } });
		f.at(day('26T02:36'), () => f.inEarlierRelease(() => f.send(flow, end)));
	} else send('26T02:36', pick(keys), { ...end, result: finish.result, meaning: ['New web pages use UI SDK. The Flow page follows later, in its own spec.', 'The `.fig` file you agree to is the only design the build may use.'] });
	return { flow, lastDecision: agreed['d-10']!, keys };
}

export function finished(screen: number): ScreenFixture {
	return f => {
		const { flow, lastDecision, keys } = settledDesign(f, { result: 'UI SDK for web pages, OpenPencil for design, and the agreed file kept in your PikPak.' });
		const later = f.stage(flow, 'implement-spec');
		const prior = Array.from({ length: 6 }, (_, i) => q(`step-${i}`, `Accept build step ${String.fromCharCode(65 + i)}?`));
		const earlier = f.send(later, round('Building the agreed design.', ...prior), ...prior.map(item => pick(item.ref)));
		const next = f.send(later, round('The tool needs one key.', answer('one', 'How many keys should the tool use?', 'one key', { ...retry(keys, 'One key now works.'), reopens: lastDecision, reopened_by_answer: keys })));
		f.send(later, pick(next.one!), { kind: 'close', decisions: [...prior.map(item => ({ question: earlier[item.ref], text: item.title })), { question: next.one, text: 'agents use one PikPak key, not two.' }] });
		return {
			url: `${flow.live.url}#${flow.stage}`,
			async act(page) {
				const buttons = screen === 37 ? [/^Q1 Move/, /^Q6 What/] : screen === 38 ? [/^Agent decisions/, /^D1 Does/, /^Background$/] : [];
				for (const name of buttons) await page.getByRole('button', { name }).click();
				if (buttons.length) await page.getByText('What it means now', { exact: true }).click();
				await page.keyboard.press('Home');
			},
			async check(page) {
				await page.getByRole('link', { name: 'Implement spec Q7' }).first().waitFor();
				await page.getByRole('button', { name: /^Q6 What/, expanded: screen === 37 }).waitFor();
				await page.getByRole('button', { name: /^Background$/, expanded: screen === 38 }).waitFor();
				await page.waitForFunction(() => scrollY === 0);
			},
		};
	};
}
export const finishedFixtures = { 36: finished(36), 37: finished(37), 38: finished(38) };
