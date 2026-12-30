import { Database } from 'bun:sqlite';
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { copyTree } from '../../../../tests/support/copy-tree.ts';
import { installFlowRuntimePackage } from '../../../../tests/support/flow-runtime-package.ts';
import { projectStorage } from '../../../../tests/support/flow-store.ts';

const [evidence, installed] = process.argv.slice(2);
if (!evidence || !installed) throw Error('Usage: bun flow-update.ts <new evidence dir> <installed git revision>');
const root = resolve(import.meta.dir, '../../../..');
const out = resolve(evidence);
mkdirSync(out);
const temp = realpathSync(mkdtempSync('/tmp/vstack-update-'));
const [home, project, plugin] = ['home', 'project', 'plugin'].map(name => join(temp, name)) as [string, string, string];
const skills = ['flow-page', 'vstack-tmp', 'vstack-figures'];
const listener = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } });
const port = String(listener.port);
listener.stop(true);
// Keep the caller's session, agent and plugin settings out of the disposable home.
const env = { PATH: process.env.PATH, HOME: home, VSTACK_FLOW_PORT: port };
const commands: object[] = [];

function run(argv: string[], cwd = project) {
	const { exitCode, stdout, stderr } = Bun.spawnSync(argv, { cwd, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
	commands.push({ argv, cwd, exitCode, stdout: stdout.toString(), stderr: stderr.toString() });
	save('commands', commands);
	assert.equal(exitCode, 0, stderr.toString());
	return stdout.toString();
}
const cli = (...args: string[]) => JSON.parse(run([process.execPath, join(plugin, 'skills/flow-page/scripts/flow-page.ts'), ...args, '--session', 'update']));
const save = (name: string, value: unknown) => writeFileSync(join(out, `${name}.json`), JSON.stringify(value, null, 2));

mkdirSync(join(home, '.omp/plugins/node_modules'), { recursive: true });
mkdirSync(project);
mkdirSync(plugin);
run(['git', 'init', '-q']);
run(['bash', '-c', 'set -o pipefail; git archive "$1" "${@:3}" | tar -x -C "$2"', '_', installed, temp, 'plugin/package.json', ...skills.map(name => `plugin/skills/${name}`)], root);
installFlowRuntimePackage(plugin);
symlinkSync(plugin, join(home, '.omp/plugins/node_modules/vstack'));

const storage = projectStorage(home, project);
const database = join(storage, 'flow.db');
const fixture = join(root, 'tests/fixtures/flow-9.0.25');
mkdirSync(storage, { recursive: true });
const seed = new Database(database);
seed.exec(readFileSync(join(fixture, 'flow.sql'), 'utf8'));
for (const { folder, slug } of seed.query<{ folder: string; slug: string }, []>('SELECT folder, slug FROM flows').all()) {
	mkdirSync(join(storage, 'flow', folder, 'data'), { recursive: true });
	if (slug === 'inventory') copyTree(join(fixture, 'assets'), join(storage, 'flow', folder, 'assets'));
}
seed.close();
function stored() {
	const db = new Database(database, { readonly: true });
	try { return db.query('SELECT id, revision, CAST(state AS BLOB) FROM flows ORDER BY id').values(); }
	finally { db.close(); }
}

const slugs = ['shelves', 'inventory', 'archive'];
const before = stored();
const browser = await chromium.launch();
let polling = true;
try {
	const urls = Object.fromEntries(slugs.map(slug => [slug, cli('show', '--flow', `slug:${slug}`).live.url as string]));
	const url = urls.shelves!;
	const versions = async () => await (await fetch(new URL('versions', url))).json() as { hostGeneration: string; readerGeneration: string };
	const old = await versions();
	const identity = () => {
		const { pid, port, instance } = cli('host', 'status').host;
		return { pid, port, instance, secrets: new Bun.CryptoHasher('sha256').update(readFileSync(join(home, '.vstack/host/secrets.json'))).digest('hex') };
	};
	const host = identity();
	const page = await browser.newPage({ viewport: { width: 880, height: 1000 } });
	const errors: string[] = [];
	page.on('pageerror', error => errors.push(error.message));
	const shot = async (name: string) => Bun.write(join(out, `${name}.webp`), await new Bun.Image(await page.screenshot({ fullPage: true })).webp({ lossless: true }).bytes());
	await page.goto(url);
	await page.getByRole('main').waitFor();
	await shot('open-page-before');

	const requests = { served: 0, failed: [] as string[], generations: new Set<string>() };
	const poll = (async () => {
		while (polling) {
			for (const route of ['versions', 'content', '']) {
				try {
					const response = await fetch(new URL(route, url), { signal: AbortSignal.timeout(5000) });
					const body = await response.text();
					if (!response.ok) requests.failed.push(`${route || 'page'}: HTTP ${response.status}`);
					else requests.served++;
					if (route === 'versions') requests.generations.add(JSON.parse(body).hostGeneration);
				} catch (error) { requests.failed.push(`${route || 'page'}: ${error}`); }
			}
			await Bun.sleep(20);
		}
	})();
	// git pull replaces files one by one while the installed host keeps running.
	for (const name of skills) {
		run(['rsync', '-a', '--delete', `${root}/plugin/skills/${name}/`, `${plugin}/skills/${name}/`]);
		await Bun.sleep(700);
	}
	const deadline = Date.now() + 30_000;
	let next = old;
	while (next.hostGeneration === old.hostGeneration) {
		assert(Date.now() < deadline, 'The installed host did not start the new version');
		await Bun.sleep(100);
		next = await versions();
	}
	await Bun.sleep(1000);
	polling = false;
	await poll;
	const summary = { installed: run(['git', 'rev-parse', installed], root).trim(), served: requests.served, failed: requests.failed, generations: [...requests.generations], old, next, host };
	save('summary', summary);
	assert.deepEqual(requests.failed, []);
	assert.equal(requests.generations.size, 2, 'Expected only the installed and updated generations');
	assert.notEqual(next.readerGeneration, old.readerGeneration);
	assert.deepEqual(identity(), host);

	const status = page.getByLabel('Catch-up').getByRole('status');
	await status.getByText('Nothing is waiting on you.').waitFor({ timeout: 15_000 });
	assert.equal(page.url().split('#')[0], url);
	await shot('open-page-after');
	for (const [slug, line] of [['shelves', 'Nothing is waiting on you.'], ['inventory', 'Stuck. The label printer is out of paper.'], ['archive', 'Nothing is waiting on you.']] as const) {
		assert.equal(cli('show', '--flow', `slug:${slug}`).live.url, urls[slug]);
		await page.goto(urls[slug]!);
		await status.getByText(line.split('. ').at(-1)!).waitFor({ timeout: 5000 });
		assert.equal(await page.getByLabel('Catch-up').getByText(/^Goal/).count(), 0, `${slug} has an invented goal`);
		await shot(slug);
	}
	assert.deepEqual(errors, []);
	assert.deepEqual(stored(), before);
	console.log(JSON.stringify({ ok: true, ...summary }));
} finally {
	polling = false;
	await browser.close();
	try { console.log(JSON.stringify(cli('host', 'stop').host)); }
	finally { rmSync(temp, { recursive: true, force: true }); }
}
