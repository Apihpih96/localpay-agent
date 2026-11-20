import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
  return port;
}

test('local server serves every browser module and fail-closes quotes without the event tag', async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), CELO_ATTRIBUTION_CODE: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const origin = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (child.exitCode !== null) throw new Error(`Server exited early: ${output}`);
      try {
        const response = await fetch(`${origin}/`, { signal: AbortSignal.timeout(300) });
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));
    }
    assert.equal(ready, true, `Server did not start: ${output}`);

    const pageResponse = await fetch(`${origin}/`);
    assert.match(pageResponse.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(pageResponse.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const page = await pageResponse.text();
    assert.match(page, /src=\"\/app\.js\"/);
    assert.match(page, /href=\"\/style\.css\"/);
    const css = await fetch(`${origin}/style.css`);
    assert.equal(css.status, 200);
    const offlineDemo = await fetch(`${origin}/demo`);
    assert.equal(offlineDemo.status, 200);
    assert.match(await offlineDemo.text(), /SIMULATED ONLY/);
    const app = await fetch(`${origin}/app.js`).then((response) => response.text());
    assert.match(app, /from '\.\/transaction-guards\.mjs'/);
    const guards = await fetch(`${origin}/transaction-guards.mjs`);
    assert.equal(guards.status, 200);
    assert.match(guards.headers.get('content-type'), /javascript/);
    assert.match(await guards.text(), /buildCeloTransaction/);

    const config = await fetch(`${origin}/api/config`).then((response) => response.json());
    assert.equal(config.attributionReady, false);
    const noTagQuote = await fetch(`${origin}/api/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ asset: 'wARS', amount: '1', taker: '0x1111111111111111111111111111111111111111', recipient: '0x2222222222222222222222222222222222222222' }),
    });
    assert.equal(noTagQuote.status, 400);
    assert.match((await noTagQuote.json()).error, /exact code issued for this event/);

    const foreignOrigin = await fetch(`${origin}/api/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://example.invalid' },
      body: '{}',
    });
    assert.equal(foreignOrigin.status, 403);
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((resolveDelay) => setTimeout(resolveDelay, 1000))]);
  }
});
