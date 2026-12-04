function settings(theme: 'light' | 'dark') {
  return `<!doctype html>
<html lang="en" data-theme="${theme}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>Settings</title>
  <style>
    :root {
      color-scheme: light dark;
      --background: light-dark(oklch(97% 0.012 250), oklch(19% 0.018 250));
      --panel: light-dark(oklch(100% 0 none), oklch(27% 0.022 250));
      --text: light-dark(oklch(24% 0.025 250), oklch(94% 0.012 250));
      --border: light-dark(oklch(85% 0.020 250), oklch(45% 0.030 250));
      --settings-padding: clamp(1rem, 0.93rem + 1.19vw, 2rem);
      background: var(--background);
      color: var(--text);
      font: 1rem / 1.5 system-ui, sans-serif;
    }
    [data-theme="light"] { color-scheme: light; }
    [data-theme="dark"] { color-scheme: dark; }
    body { margin: 0; }
    main, header, section { display: grid; gap: 0.5rem; }
    main { gap: 1.5rem; padding: var(--settings-padding); }
    section {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
      padding: 1rem;
    }
    h1, h2, p { margin: 0; }
    h1 { font-size: 1.75rem; }
    h2 { font-size: 1.125rem; }
  </style>
</head>
<body>
  <main>
    <header>
      <p>Cedar test workspace</p>
      <h1>Settings</h1>
    </header>
    <section aria-labelledby="display">
      <h2 id="display">Display</h2>
      <p>Preferences for this workspace.</p>
    </section>
  </main>
</body>
</html>`;
}

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  routes: {
    '/settings': {
      GET: request => new Response(settings(new URL(request.url).searchParams.get('theme') === 'dark' ? 'dark' : 'light'), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    },
  },
  fetch: () => new Response(null, { status: 404 }),
});
console.log(new URL('/settings', server.url).href);
