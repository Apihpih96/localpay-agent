import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseTextileQuote } from '../quote-release.mjs';

test('quote release distinguishes confirmed, rejected, and interrupted responses', async () => {
  assert.deepEqual(await releaseTextileQuote(async () => ({ response: { ok: true, status: 200 } })), { ok: true, status: 200 });

  const rejected = await releaseTextileQuote(async () => ({ response: { ok: false, status: 503 } }));
  assert.equal(rejected.status, 503);
  assert.match(rejected.message, /expire at the displayed deadline/);

  const interrupted = await releaseTextileQuote(async () => { throw new Error('network timeout'); });
  assert.equal(interrupted.status, 502);
  assert.match(interrupted.message, /can’t tell whether it released the quote/);
  assert.match(interrupted.message, /expire at the displayed deadline/);
});
