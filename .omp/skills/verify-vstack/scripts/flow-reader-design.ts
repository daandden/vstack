import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page } from 'playwright-core';
import type { Fixture } from './flow-reader-capture.ts';
import { compare, inspect, offlinePage } from './flow-reader-comparison.ts';
import { fixtures, pageStates, type ScreenFixture } from './flow-reader-fixtures.ts';
import screens from './flow-reader-screens.json';

type Screen = typeof screens[number];
const theme = (screen: Screen) => screen.theme === 'Mocha' ? 'dark' : 'light';
const save = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value, null, 2));

function agreedFile(root: string, sha256: string) {
	const file = resolve(process.env.VSTACK_DESIGN_BASELINES ?? '.design-baseline', `${sha256}.html`);
	const verifier = join(root, 'plugin/skills/doop/scripts/design-baseline.ts');
	const result = Bun.spawnSync([process.execPath, verifier, 'verify', '--sha256', sha256, file]);
	if (result.exitCode !== 0) throw Error(result.stderr.toString().trim());
	return file;
}

async function evidence(page: Page, path: string, frame: Awaited<ReturnType<typeof inspect>>, viewportOnly: boolean) {
	const png = await page.screenshot({ fullPage: !viewportOnly, clip: frame.crop });
	await Bun.write(`${path}.webp`, await new Bun.Image(png).webp({ lossless: true }).bytes());
	await Bun.write(`${path}.aria.txt`, await page.locator('body').ariaSnapshot());
	save(`${path}.json`, { viewport: page.viewportSize(), ...frame });
}

async function capture(f: Fixture, screen: Screen, agreed: Page, fixture: ScreenFixture, path: string, first: boolean, part?: string) {
	const view = fixture(f);
	const expected = await inspect(agreed, { part, viewportOnly: first, diagram: view.diagram?.agreed, preview: view.preview?.agreed });
	const size = expected.crop ?? agreed.viewportSize()!;
	const { page, errors } = await f.openPage(theme(screen), size.height, { width: size.width });
	try {
		if (view.beforeOpen) {
			await view.beforeOpen(page);
			await page.goto(view.url, { waitUntil: 'domcontentloaded' });
		} else await f.go(page, view.url);
		await view.act?.(page);
		await view.check(page);
		const dark = await page.locator('html').evaluate(el => el.classList.contains('dark'));
		if (dark !== (theme(screen) === 'dark')) throw Error(`Expected ${screen.theme}`);
		// A state shows the top of a page. The reader can still have entries below its frame.
		if (part) {
			await page.keyboard.press('Home');
			await page.waitForFunction(() => scrollY === 0);
		}
		const viewportOnly = first || !!part;
		const actual = await inspect(page, { viewportOnly, diagram: view.diagram?.reader, preview: view.preview?.reader });
		await Promise.all([
			evidence(agreed, `${path}-agreed`, expected, first),
			evidence(page, `${path}-reader`, actual, viewportOnly),
		]);
		if (errors.length) throw Error(errors.join('\n'));
		const findings = compare(expected, actual);
		save(`${path}-findings.json`, findings);
		return { part, first, url: page.url(), path, count: findings.length, kinds: [...new Set(findings.map(f => f.kind))] };
	} finally { await page.context().close(); }
}

async function runScreen(f: Fixture, screen: Screen, file: string, requested?: string) {
	const { number, width, height, sha256 } = screen;
	if (number !== 72 && !fixtures[number]) return { status: 'not proved', reason: `No fixture for screen ${number}` };
	const bytes = readFileSync(file);
	const digest = createHash('sha256').update(bytes).digest('hex');
	if (digest !== sha256) throw Error(`${file}: expected ${sha256}, found ${digest}`);
	const agreed = await offlinePage(f.browser, { width, height }, theme(screen));
	const captures = [];
	const gaps: string[] = [];
	try {
		await agreed.setContent(bytes.toString());
		const parts: (string | undefined)[] = number === 72 ? await agreed.locator('main > div > p').allTextContents() : [undefined];
		if (number === 72 && new Set(parts).size !== 12) throw Error('Expected twelve named page states');
		if (requested && !parts.includes(requested)) throw Error(`Unknown page state: ${requested}`);
		for (const first of width === 880 ? [false, true] : [false]) {
			if (first) await agreed.setViewportSize({ width, height: 1000 });
			for (const [index, part] of parts.entries()) {
				if (requested && requested !== part) continue;
				if (first && part) {
					const box = await agreed.getByText(part, { exact: true }).locator('xpath=following-sibling::*[1]').boundingBox();
					if (box && box.y >= 1000) continue;
				}
				const fixture = part ? pageStates[part] : fixtures[number];
				if (!fixture) {
					if (!first) gaps.push(`No fixture for ${part}`);
					continue;
				}
				const path = join(f.out, `${number}${part ? `-${index + 1}` : ''}-${first ? 'first' : 'full'}`);
				try { captures.push(await capture(f, screen, agreed, fixture, path, first, part)); }
				catch (error) { gaps.push(`${path}: ${error}`); }
			}
		}
	} finally { await agreed.close(); }
	if (gaps.length) return { status: 'not proved', reason: gaps.join('; '), captures };
	return { status: captures.some(c => c.count) ? 'findings' : 'passed', captures };
}

export async function design(f: Fixture, args: string[]) {
	const part = args[0] === '72' && args[1] === '--part' && args.length === 3 ? args[2] : undefined;
	const numbers = part ? [72] : args.length === 1 && args[0] === 'all' ? screens.map(s => s.number) : args.map(Number);
	if (!numbers.length || numbers.some(n => !screens.some(s => s.number === n))) throw Error('Give screen numbers 1 to 72 or all');
	const selected = screens.filter(s => numbers.includes(s.number));
	const files = new Map<string, string>();
	for (const { sha256 } of selected) {
		if (!files.has(sha256)) files.set(sha256, agreedFile(f.root, sha256));
	}
	const report = [];
	for (const screen of selected) {
		const file = files.get(screen.sha256)!;
		const result = await runScreen(f, screen, file, part);
		report.push({ ...screen, file, part, ...result });
		console.log(screen.number, screen.name, result.status, result.reason ?? result.captures?.map(c => `${c.count}: ${c.kinds.join(', ')}`));
	}
	save(join(f.out, 'comparison.json'), report);
	if (report.some(screen => screen.status !== 'passed')) process.exitCode = 1;
}
