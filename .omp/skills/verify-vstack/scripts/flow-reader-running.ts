import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import { option, pick, q, round, words } from './flow-reader-stage-cases.ts';
import { account, sessions } from './flow-reader-round.ts';

const sdk = 'UI SDK and OpenPencil';
const goal = 'agents build web pages with UI SDK and hand over designs from OpenPencil.';
const canvas = 'Agents draw on a canvas';
const canvasGoal = 'agents can draw and check a design on a local canvas.';
const answer = (ref: string, title: string, answer: string, extra = {}) => q(ref, title, {
	options: [option(answer, `Settles the ${ref} choice.`, `Changing ${ref} takes more work.`, { does: `Accept the ${ref} choice.` })], ...extra,
});

const building: ScreenFixture = f => {
	const flow = f.open(sdk, 'implement-spec', goal, 'Two agents are building.');
	const ticket = (id: string, title: string, state: string, blockers: string[], now?: string) => ({ id, title, url: `https://example.test/${id}`, state, blockers, now });
	f.send(flow, round('The four tickets are ready.', sessions, account), pick('sessions'), pick('account'),
		{ kind: 'wayfinder', tickets: [
			ticket('618', 'UI SDK skill', 'resolved', []),
			ticket('619', 'UI SDK in web guidance', 'claimed', ['618'], 'testing in a new Nuxt app'),
			ticket('620', 'OpenPencil design work', 'claimed', ['618'], 'writing the skill'),
			ticket('621', 'Design files in PikPak', 'blocked', ['620']),
		] },
		{ kind: 'task', title: 'UI SDK skill', state: 'done', evidence: ['#618 · done, 153 checks passed'] },
		{ kind: 'task', title: 'A helper script failed and was repaired', state: 'done', evidence: ['repaired as #624'] });
	return {
		url: `${flow.live.url}#${flow.stage}`,
		diagram: { agreed: '.only-w svg', reader: '.tickets .diagram' },
		async check(page) {
			await page.getByRole('img', { name: /testing in a new Nuxt app/ }).locator('svg').waitFor();
			await page.getByRole('button', { name: /A helper script failed/ }).waitFor();
		},
	};
};

const waiting: ScreenFixture = f => {
	const now = 'Three of four tickets are done. The last one, Design files in PikPak, waits for you.';
	const flow = f.open(sdk, 'implement-spec', goal, now);
	const first = f.send(flow, round('The first tickets are ready.', sessions, account, q('keys', 'Are the two keys in place?'),
		answer('design', 'Is this Checkout page the agreed test design?', 'Agree'), answer('changed', 'Do you agree to the changed Checkout page?', 'Agree'),
		answer('permission', 'Which permission did you give the second key?', 'Not sure'),
		answer('test', 'How should the agent check the second key?', 'test once whether the key can delete, then decide')),
		pick('sessions'), pick('account'), words('keys', 'please do this for me', { outcome: 'resolved', basis: 'please do this for me', decision: 'The agent sets up the keys.' }),
		pick('design'), pick('changed'), pick('permission'), pick('test'));
	f.file('keys.mmd', `flowchart LR
 a["Upload step<br/>saves the agreed design"] upload@-->|full key| b["PikPak, with the full key<br/>may write, and has to"]
 c["Build and check<br/>only download the design"] read@-->|second key| d["PikPak, with the second key<br/>should only read, but it uploaded a file"]:::bad
 class upload ok
 class read bad`);
	const title = 'The key meant only for reading can upload. Which keys do we use?';
	const { access } = f.send(flow,
		{ kind: 'result', shape: 'timeline', title: 'What the build did, step by step', entries: Array.from({ length: 28 }, (_, i) => ({ title: `Build step ${i + 1}`, outcome: 'noted' })) },
		{ kind: 'attachment', type: 'mermaid', path: 'keys.mmd', ref: 'diagram', caption: 'Which step uses which key today', origin: 'Build report' },
		round(now, q('access', title, {
			again: first.test, brief: { again_note: ': the agent did not run the test you chose', asked_again_because: 'not done. It would mean trying to break PikPak’s protection, so the agent stopped.' },
			description: 'Agents use two keys for your PikPak. The second one was meant only for reading, but in a test it could upload a file. Nobody knows if it can also change or delete files. You were not sure which permission you gave it (Q6), so you showed its page in PikPak: only “Read files”. A new read-only key would get the same permission, so making one does not help.',
			example: 'This matters when a key leaks. For example, a key can end up in a build log, and then everyone who reads that log can use it. If someone changes a design with it, the build stops and you upload the design again.',
			needs: [{ kind: 'context-diagram', need: 'Compare the two keys.' }], figures: [{ kind: 'context-diagram', attachment: 'diagram' }],
			options: [
				{ label: 'Keep both keys as they are, with a warning', does: 'Agents keep using both keys. Their instructions now warn that the second key may not be read-only.', recommended: 'Best for you, because your full key stays out of the build and the check.', gains: ['A leak from the build or the check does not give away your full key.', 'Ships now, with an honest warning.'], costs: ['The second key can upload. Nobody knows if it can also change or delete files, so a leak may still do harm.', 'Two keys to renew instead of one.'] },
				{ label: 'Use only the full key', does: 'All three steps use the same key. The second key goes away.', gains: ['One key to create and renew.', 'Nothing is promised that may be false.'], costs: ['A leak from any step can change your files.'] },
				{ label: 'Leave design files out for now', does: 'The other three tickets ship. This one waits until PikPak explains what the second key may do.', gains: ['Nothing ships with an unclear key.'], costs: ['Agreed designs are not saved to PikPak yet.', 'Until then they exist only on your Mac.'] },
			],
		})));
	return {
		url: `${flow.live.url}#${access}`, diagram: { agreed: '.canvas.f3', reader: '.decision-visual' },
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('heading', { name: title }).waitFor();
			await page.getByRole('img').locator('svg').waitFor();
			await page.getByRole('button', { name: /28 steps so far/ }).waitFor();
			await page.waitForFunction(() => window.scrollY === 0);
		},
	};
};

const stuck: ScreenFixture = f => {
	const flow = f.open(canvas, 'implement-spec', canvasGoal);
	const tasks = ['Repair the test that fails sometimes', 'Code review', 'Final check'].map((title, i) => ({ kind: 'task', ref: `work-${i}`, title }));
	const title = 'Allow omp to read network volumes';
	f.send(flow, ...tasks, { kind: 'blocker', text: 'macOS blocks omp from reading its working copies, so no agent can continue.', tasks: tasks.map(t => t.ref), user: {
		title, description: 'Agents work in separate copies of your repo. Those copies sit on a drive that macOS counts as a network volume, and it now refuses every read.',
		steps: ['Open System Settings, then Privacy & Security, then Files & Folders.', 'Turn on **Network Volumes** for omp. It may be listed as `omp`, `19.4.1` or `Tern`.', 'Restart omp and type “continue” in this session.'],
		tried: ['Connected the drive again: still refused.', 'Read it from outside omp: also refused, so the cause is not in vstack.'],
		safe: '**Nothing is lost.** Three tickets are finished and saved. The fourth starts again when you type “continue”.',
	} });
	editStoredFlow(f.home, flow.flow, state => { state.progress!.blockers[0]!.opened = '2026-12-04T23:46:00Z'; });
	return { url: `${flow.live.url}#${flow.stage}`, async check(page) {
		await page.getByRole('heading', { name: title }).waitFor();
		await page.getByText('Stuck since 4 Dec 23:46').waitFor();
	} };
};

const tests = [
	['May the agent run up to ten real test sessions?', 'Yes, ten'], ['May it test with your PikPak once?', 'Yes, once'],
	['Run all checks before the review and at the end?', 'Yes, both times'], ['Run them again after two text fixes?', 'Yes, once'],
	['Repair the cleanup test in this pull request?', 'Yes, as its own change'], ['Run all checks again after that repair?', 'Yes, once'],
	['How does the checker get your two design approvals?', 'I answer live'], ['Restart the three sessions that stopped?', 'Yes, all three'],
	['Pay for a second full check?', 'Yes, one'], ['Replace the PikPak key and start again?', 'Yes'], ['Run check 4 while you are here?', 'Yes, now'],
	['Do you agree to this Checkout design?', 'Yes'], ['Run check 5 now?', 'Yes'], ['Run all tests once more in this check?', 'Yes, once'],
	['Do you agree to the new Checkout design?', 'Yes'], ['Do you agree to its second version?', 'Yes'], ['Run check 6 now?', 'Yes'],
] as const;
export const longStage: ScreenFixture = f => {
	const flow = f.open(canvas, 'implement-spec', canvasGoal);
	const earlier = tests.map(([title, label], i) => answer(`test-${i}`, title, label));
	const permission = 'How may the check open files in OpenPencil?';
	const refs = f.send(flow,
		{ kind: 'background', title: 'Local design checks', summary: 'Agents use a local canvas.', sections: [{ heading: 'Tests', body: 'Test files need access.' }], sources: ['Local test log'] },
		...Array.from({ length: 20 }, (_, i) => ({ kind: 'assumed', decision: `Delivery choice ${i + 1}`, pick: i ? `Keep test ${i}.` : 'One pull request.', why: 'The changes ship together.', example: i ? undefined : 'one pull request' })),
		round('The test needs permission.', ...earlier, answer('drive', 'Restart the drive so check 6 can run?', 'Yes, now'), q('open', permission)),
		...earlier.map((item, i) => i === 9 ? words(item.ref, 'please use pikpak cli', { outcome: 'resolved', basis: 'please use pikpak cli', decision: 'The agent uses PikPak’s own tool.' }) : pick(item.ref)), pick('drive'));
	const next = f.send(flow, round('The drive is back.',
		answer('allow', permission, 'I click Allow', { again: refs.open, brief: { asked_again_because: 'The test still needs permission.' } }),
		answer('clicked', 'Did OpenPencil ask, and what did you click?', 'I clicked Allow'),
		answer('again', 'Run all tests once more in check 7?', 'Yes'), answer('files', 'Click Allow for two test files?', 'Done')),
		pick('allow'), pick('clicked'), pick('again'), pick('files'));
	f.send(flow, { kind: 'status', verdict: 'Final check 7 is running.', sentence: 'Check 6 failed, because OpenPencil refused its test files. You allowed them in Q22.', answers: { through: refs['test-16'], result: 'tests and designs allowed' } },
		...[4, 6, 12, 16, 8, 6].map((passed, i) => ({ kind: 'check', name: 'Final checks', outcome: 'failed', evidence: [`Verification log ${i + 1}`], run: { number: i + 1, passed, total: 19, reason: i === 5 ? 'OpenPencil refused the test files' : undefined } })),
		{ kind: 'check', name: 'Final checks', outcome: 'pending', run: { number: 7, total: 19, scope: 'all tests', allowed_by: next.again } });
	return { url: `${flow.live.url}#${flow.stage}`, async check(page) {
		await page.getByRole('button', { name: /Q22 Click Allow/ }).waitFor();
		await page.getByRole('button', { name: /Show Q1 to Q17/, expanded: false }).waitFor();
	} };
};

export const runningFixtures = { 33: waiting, 34: building, 35: stuck, 39: longStage };
