import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { decisionBrief } from '../../../../tests/support/decision-brief.ts';
import { secrets } from '../../../../plugin/skills/flow-page/scripts/live.ts';

const now = 'The four tickets are ready. The build starts after these two answers.';
export const sessions = {
	ref: 'sessions', short_name: 'run real test sessions', title: 'May the agent start real test sessions for this work?',
	description: 'Two of the four tickets can only be proven by a fresh agent that does the work for real. For example, one session builds a small Nuxt app from the new instructions and checks the keyboard and forms in a browser. Everything runs on your Mac in throwaway folders. Nothing is deployed.',
	brief: decisionBrief('test sessions', { recommended: true }),
	needs: [{ kind: 'prose', need: 'Compare the test session budgets.' }],
	options: [
		{ label: 'Yes, for this run', does: 'Up to 10 sessions: 5 while building and 5 in the final check. The agent asks again before it runs more.', recommended: 'Best for you, because the agent can fix a failure before the final check.', gains: ['Two of the four tickets are proven for real.', 'The task can reach “shipped”.'], costs: ['Uses up to 10 sessions. B uses up to 5 if its first check passes.', 'Nobody has measured how much quota one session uses.'] },
		{ label: 'Only the final check', does: 'Up to 5 sessions for one final check. If it finds a problem, the agent repairs it and asks you before the check runs again.', gains: ['Up to 5 sessions instead of 10, if the first check passes.'], costs: ['Problems show up late. A second check costs about 5 more sessions.'] },
		{ label: 'No', does: 'No real sessions run.', gains: ['No quota used.'], costs: ['Two tickets stay unproven, so the task stops before shipping.'] },
	],
};
export const account = {
	ref: 'account', short_name: 'test with your PikPak account', title: 'May the agent test with your real PikPak account?',
	description: 'This work saves agreed design files in your PikPak. The test makes its own folder there and uploads two small files: a test design, and a wrong copy of it that the check must refuse. Then it tries one more upload with the read-only key, which PikPak should refuse.\n\n**Your part:** you create two keys in PikPak’s settings. One can upload, move and rename files. The other can only read them. PikPak cannot limit a key to one folder, so both work for your whole account, and the agent itself has to stay in its test folder. You give the keys privately when the test starts. vstack does not store them, and you delete them afterwards.',
	brief: decisionBrief('account access', { recommended: true }),
	needs: [{ kind: 'prose', need: 'Check the reach of the two keys.' }],
	options: [
		{ label: 'Yes, I will provide the keys', does: 'The agent asks for the keys when the test starts.', recommended: 'Best for you, because a broken upload would otherwise first show up in your real work.', gains: ['You know the upload and the check work, instead of assuming it.'], costs: ['The first key could also change your other files.', 'Two keys to create when the test starts, and to delete afterwards.'] },
		{ label: 'Ship without that test', does: 'The feature ships and lists what was not tested.', gains: ['No setup for you.'], costs: ['A broken upload would only show when you use it.'] },
	],
};

export const round = (ahead: boolean): ScreenFixture => f => {
	const flow = f.open('UI SDK and OpenPencil', 'implement-spec', 'agents build web pages with UI SDK and hand over designs from OpenPencil.', now);
	const refs = f.send(flow, { kind: 'round', now, questions: [sessions, account] });
	const url = new URL(flow.live.url);
	const lease = { key: decodeURIComponent(url.pathname.split('/')[2]!), session: 'reader-round-fixture', picker: flow.flow };
	const report = async (fields: object) => {
		const response = await fetch(new URL('/.host/picker', url), {
			method: 'PUT', headers: { authorization: `Bearer ${secrets(f.home).control}`, 'content-type': 'application/json' },
			body: JSON.stringify({ ...lease, ...fields }),
		});
		if (!response.ok) throw Error(`Picker report: ${response.status}`);
	};
	return {
		url: `${url}#${refs.sessions}`,
		async beforeOpen() {
			await report({ flow: flow.flow, stage: flow.stage, questions: [refs.sessions, refs.account], expires: Date.now() + 30_000 });
			await report({ question: refs.sessions, sequence: 1 });
		},
		async act(page) {
			await page.waitForFunction(() => 'flowReaderAgent' in window);
			await page.getByRole('heading', { name: sessions.title }).waitFor();
			if (ahead) {
				await page.getByRole('link', { name: 'Q2, test with your PikPak account' }).click();
				await page.mouse.move(0, 0);
			}
			await page.keyboard.press('Home');
		},
		async check(page) {
			await page.getByRole('heading', { name: ahead ? account.title : sessions.title }).waitFor();
			await page.getByRole('status').filter({ hasText: ahead ? 'The picker still shows Q1.' : now }).waitFor();
			await page.getByRole('link', { name: ahead ? 'back to Q1, in the picker now' : 'Q2, test with your PikPak account' }).waitFor();
			await page.waitForFunction(() => window.scrollY === 0);
		},
	};
};

export const roundFixtures = { 13: round(false), 14: round(true) };
