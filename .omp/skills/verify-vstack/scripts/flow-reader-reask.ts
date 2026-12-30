import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { history, pick, q, round, words } from './flow-reader-stage-cases.ts';

export const reask: ScreenFixture = f => {
	const now = 'The comparison and the prototype you asked for are done. The spec waits for this.';
	const flow = f.open('UI SDK and OpenPencil', 'grill-with-docs', 'agents build web pages with UI SDK and hand over designs from OpenPencil.', now);
	const title = 'How do agents reach your PikPak?';
	const earlier = history(9);
	const first = f.send(flow, round('The design needs shared storage.', ...earlier, q('access', title)), ...earlier.map(item => pick(item.ref))).access!;
	f.send(flow, words(first, 'compare official PikPak cli with rclone, which one optimal for this job', { outcome: 'question', unresolved: 'Compare the two tools.' }));
	const second = f.send(flow, round('The two tools have been compared.', q('access', title, {
		again: first, brief: { asked_again_because: 'PikPak’s tool keeps your login safer. rclone is a free tool that also works with other cloud storage.' },
	}))).access!;
	f.send(flow, words(second, 'i need you attempt prototype first, does OpenPencil S3 storage support scripting? can rclone serve s3 bridge storage to pikpak successfully', { outcome: 'question', unresolved: 'Test whether the two tools work together.' }));
	const { access } = f.send(flow, round(now, q('access', title, {
		again: second, brief: { again_note: 'now with test results', asked_again_because: 'OpenPencil could not save through rclone. A script could.' },
		description: 'Today an agreed design is not saved anywhere shared. The plan is to keep it in your PikPak. One step uploads it. Two later steps, the build and the check, only download it. For example, if a key that can write ends up in a log, a stranger can change your files. A read-only key should prevent that, but nobody has tested it yet.',
		today: [
			{ text: '**PikPak’s own tool** did the whole job: upload, download, and an exact copy back.', source: 'Prototype report, line 4' },
			{ text: '**Not tested yet:** whether PikPak really refuses an upload from a read-only key.', source: 'Prototype report, line 5' },
		],
		options: [
			{ label: 'PikPak’s tool with two keys', does: 'The upload step gets a key that can write. The build and the check get a key that can only read.', recommended: 'Best for you, because two of the three steps never need to write.', gains: ['The prototype uploaded and downloaded an identical file.', 'A leaked read-only key should not change your files.'], costs: ['Two keys to create. Each one expires after 30 days to 1 year, and then you make a new one.'] },
			{ label: 'PikPak’s tool with one key', does: 'Every step uses the same key, and that key can write.', gains: ['One key to manage.'], costs: ['Any step that leaks it can change files.'] },
			{ label: 'rclone', does: 'OpenPencil saves the file on your Mac and a script uploads it. Every step signs in with your PikPak password.', gains: ['No key to renew.'], costs: ['One more script to build and keep working.', 'Your password is on every machine that checks.', 'Signing in with rclone signs you out of PikPak’s own tool.'] },
		],
	})));
	return {
		url: `${flow.live.url}#${access}`,
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByText('Q10 · Third time, now with test results', { exact: true }).waitFor();
			await page.getByRole('heading', { name: title, exact: true }).waitFor();
			await page.getByText('OpenPencil could not save through rclone. A script could.').waitFor();
			await page.waitForFunction(() => window.scrollY === 0);
		},
	};
};
