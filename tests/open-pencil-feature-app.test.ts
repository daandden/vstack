import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

const app = resolve(import.meta.dir, '../.omp/skills/verify-vstack/scripts/open-pencil-feature-app.ts');

test('serves one fixture route in either requested theme on loopback', async () => {
  const child = Bun.spawn([process.execPath, '--no-env-file', app], {
    stdout: 'pipe', stderr: 'pipe', signal: AbortSignal.timeout(5000),
  });
  const reader = child.stdout.pipeThrough(new TextDecoderStream()).getReader();
  try {
    let line = '';
    while (!line.includes('\n')) {
      const { value, done } = await reader.read();
      if (done) throw new Error(`Fixture app did not start: ${await new Response(child.stderr).text()}`);
      line += value;
    }
    const origin = new URL(line.split('\n', 1)[0]);
    expect(origin.hostname).toBe('127.0.0.1');
    for (const theme of ['light', 'dark']) {
      const page = await fetch(new URL(`/settings?theme=${theme}`, origin));
      expect(page.status).toBe(200);
      expect(page.headers.get('content-type')).toStartWith('text/html');
      let observed: string | null = null;
      await new HTMLRewriter().on('html', { element: e => { observed = e.getAttribute('data-theme'); } }).transform(page).text();
      expect<string | null>(observed).toBe(theme);
    }
    const other = await fetch(new URL('/unrelated', origin));
    expect(other.status).toBe(404);
    await other.body?.cancel();
  } finally {
    reader.releaseLock();
    child.kill();
    await child.exited;
  }
});
