import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import type { ScreenFixture } from './flow-reader-fixtures.ts';

export const demo: ScreenFixture = f => {
	const flow = f.open('Rows that fold', 'prototype', 'agree on how rows open before building them.');
	const { example } = f.send(flow,
		{ kind: 'status', verdict: 'Try it, then tell the agent in chat', sentence: 'what feels wrong. The work does not wait for this.' },
		{ kind: 'result', shape: 'prototype', ref: 'example', title: 'Rows now open in place, try it',
			summary: 'Check two things: does the closed line tell you enough, and does the page stay still when it opens?',
			rows: [
				{ q: 5, title: 'Where do the OpenPencil steps live?', answer: 'In small skills and the spec', detail: 'The steps live in a small skill that agents find by themselves. The spec carries the design you agreed to.' },
				{ q: 8, title: 'Name the design skill `open-pencil`?', answer: 'open-pencil', detail: 'The skill has the same name as the command.' },
			],
		});
	editStoredFlow(f.home, flow.flow, state => { state.results[0]!.captured = '2026-12-02T10:20:00Z'; });
	return {
		url: `${flow.live.url}#${example}`,
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('button', { name: /Where do the OpenPencil/ }).and(page.locator('[aria-expanded=true]')).waitFor();
			await page.getByRole('button', { name: /Name the design skill/ }).and(page.locator('[aria-expanded=false]')).waitFor();
			await page.getByRole('button', { name: 'Close all' }).waitFor();
		},
	};
};

export const files: ScreenFixture = f => {
	const flow = f.open('Notes in chat', 'grill-with-docs', 'ask, /btw and coach notes that look native in Tern.');
	const origin = 'A clean copy of Tern 0.9.35';
	for (const name of ['panel.webp', 'note.webp', 'notes.webm']) f.file(name, readFileSync(join(import.meta.dir, '../../../../tests/fixtures/flow-reader-files', name)));
	f.file('settings.json', JSON.stringify({ version: '0.9.35', theme: 'light' }).padEnd(1024));
	const { proof } = f.send(flow,
		{ kind: 'status', verdict: 'The agent asks you about the look next.', sentence: 'Nothing is waiting on you yet.' },
		{ kind: 'attachment', type: 'image', ref: 'panel', path: 'panel.webp', origin, caption: 'Our /btw note today is a purple panel that no other part of Tern uses.' },
		{ kind: 'attachment', type: 'image', ref: 'note', path: 'note.webp', origin, caption: 'Both pictures: a clean copy of Tern 0.9.35' },
		{ kind: 'attachment', type: 'video', ref: 'clip', path: 'notes.webm', origin, caption: 'Video: the /btw panel opens and closes' },
		{ kind: 'attachment', type: 'file', ref: 'settings', path: 'settings.json', origin, caption: 'Settings of the clean copy' },
		{ kind: 'attachment', type: 'artifact', ref: 'script', runtime: 'terminal', launch: '`bun shots.ts`', revision: 'sample', origin, caption: 'Script that takes the pictures again' },
		{ kind: 'attachment', type: 'video', ref: 'narrow', unavailable: 'the recorder stopped', origin, caption: 'Video in a narrow pane' },
		{ kind: 'result', ref: 'proof', shape: 'document', title: 'Tern has its own note look, and our note does not use it',
			sections: [{ heading: 'Proof', blocks: [
				{ prose: '**Our `/btw` note today** is a purple panel that no other part of Tern uses.' }, { figure: 'panel' },
				{ prose: '**Tern’s own note** is a grey card with a small tag.' }, { figure: 'note' }, { figure: 'clip' },
			] }], attachments: ['settings', 'script', 'narrow'],
		});
	editStoredFlow(f.home, flow.flow, state => { state.results[0]!.captured = '2026-12-02T14:05:00Z'; });
	return {
		url: `${flow.live.url}#${proof}`,
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('link', { name: /settings.json/ }).waitFor();
			await page.getByText('missing: the recorder stopped', { exact: true }).waitFor();
			await page.getByText('▶ 0:42', { exact: true }).waitFor();
			await page.waitForFunction(() => [...document.images].every(image => image.naturalWidth) && document.querySelector('video')!.readyState >= 2);
		},
	};
};
