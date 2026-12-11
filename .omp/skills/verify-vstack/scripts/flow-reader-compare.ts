import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [renderDirectory, captureDirectory, outputDirectory] = process.argv.slice(2);
if (!renderDirectory || !captureDirectory || !outputDirectory) {
	throw new Error('Usage: flow-reader-compare.ts <render groups directory> <capture groups directory> <new comparison directory>');
}
const out = resolve(outputDirectory);
mkdirSync(out);
const directories = (path: string) => [path, ...readdirSync(path).map(name => join(path, name)).filter(dir => statSync(dir).isDirectory())];
const renders = directories(resolve(renderDirectory));
const captures = directories(resolve(captureDirectory));
const map = await Bun.file(new URL('../features/flow-reader-design.md', import.meta.url)).text();
const find = (dirs: string[], filename: string) => dirs.map(dir => join(dir, filename)).find(existsSync);
const runMagick = (args: string[]) => {
	const result = Bun.spawnSync(['magick', ...args], { stdout: 'pipe', stderr: 'pipe' });
	if (result.exitCode) throw new Error(`magick ${args.join(' ')}: ${result.stderr.toString().trim()}`);
	return result.stdout.toString().trim();
};
const dimensions = (filename: string) => runMagick(['identify', '-ping', '-format', '%wx%h', filename]);
const narrowBar = {
	node: '15945', case: 'narrow', viewport: '400x988',
	baseline: '400x36+448+308', capture: '400x36+0+0',
};
const crop = (file: string, region: string, output: string) =>
	runMagick([file, '-crop', region, '+repage', '-define', 'webp:lossless=true', output]);
const difference = (baseline: string, capture: string, output: string) =>
	runMagick([baseline, capture, '-compose', 'difference', '-composite', '-define', 'webp:lossless=true', join(out, output)]);
const rows = [];
const missing: string[] = [];
for (const match of map.matchAll(/^\| `115860862:(\d+)` \| ([^|]+) \| ([^|]+) \| (\d+)×(\d+)( sheet)? \| ([^|]+) \|$/gm)) {
	const [, id, label, fixtures, width, height, sheet, theme] = match;
	const recorded = `${width}x${height}`;
	const baseline = find(renders, `${id}.png`);
	if (!baseline) missing.push(`${id}: missing exact-node export`);
	else if (dimensions(baseline) !== recorded) missing.push(`${id}: export size differs from ${recorded}`);
	const cases = [];
	if (!sheet) {
		const names = [...fixtures!.matchAll(/`([^`]+)`/g)].map(([, key]) => key!);
		let group: string | undefined;
		for (const name of names) {
			const [prefix, example] = name.split('/');
			if (example) group = prefix;
			const key = example ?? prefix;
			const dirs = captures.filter(dir => dir.split('/').at(-1) === group || dir.split('/').at(-1)?.startsWith(`${group}-`));
			const suffix = `${key}-${theme!.trim().toLowerCase()}`;
			const image = find(dirs, `${suffix}.webp`), aria = find(dirs, `${suffix}.aria.txt`), geometry = find(dirs, `${suffix}.json`);
			if (!image || !aria || !geometry) { missing.push(`${id}/${key}: incomplete viewport, ARIA, or coordinates`); continue; }
			const region = id === narrowBar.node && key === narrowBar.case ? narrowBar : undefined;
			const viewport = region?.viewport ?? recorded;
			if (dimensions(image) !== viewport) { missing.push(`${id}/${key}: capture size differs from ${viewport}`); continue; }
			const opposite = theme!.trim() === 'Mocha' ? 'latte' : 'mocha';
			if (!find(dirs, `${key}-${opposite}.full.webp`) || !find(dirs, `${key}-${opposite}.aria.txt`)) missing.push(`${id}/${key}: missing opposite-theme capture`);
			const delta = baseline && `${id}-${key}.delta.webp`;
			if (region && baseline && delta) {
				const baselineRegion = join(out, `${id}-${key}.baseline.webp`);
				const captureRegion = join(out, `${id}-${key}.capture.webp`);
				crop(baseline, region.baseline, baselineRegion);
				crop(image, region.capture, captureRegion);
				difference(baselineRegion, captureRegion, delta);
				cases.push({ key, image, aria, geometry, viewport, delta, region, baselineRegion, captureRegion });
			} else {
				if (delta) difference(baseline!, image, delta);
				cases.push({ key, image, aria, geometry, viewport, delta });
			}
		}
	}
	rows.push({ id: `115860862:${id}`, label: label!.trim(), kind: sheet ? 'reference' : 'screen', viewport: recorded, theme: theme!.trim(), baseline, cases });
}
const screenCount = rows.filter(row => row.kind === 'screen').length;
if (rows.length !== 38 || screenCount !== 34 || new Set(rows.map(row => row.id)).size !== rows.length) {
	missing.push(`Expected 34 screen nodes plus four reference nodes; read ${screenCount} screen nodes in ${rows.length} rows`);
}
writeFileSync(join(out, 'index.json'), JSON.stringify({ rows, missing }, null, 2));
console.log(`${screenCount} screen rows, ${rows.length - screenCount} reference sheets, ${missing.length} missing or invalid inputs. Inspect each pair before grading.`);
if (missing.length) throw Error(missing.join('\n'));
