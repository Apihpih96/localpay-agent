import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertQuoteWallet, buildCeloTransaction } from '../public/transaction-guards.mjs';

const from = '0x1111111111111111111111111111111111111111';
const to = '0x2222222222222222222222222222222222222222';
const data = `0xa9059cbb${'0'.repeat(128)}`;

test('transaction builder pins token calls to Celo mainnet and zero native value', () => {
  assert.deepEqual(buildCeloTransaction({ from, to, data }), { from, to, data, value: '0x0', chainId: '0xa4ec' });
  assert.throws(() => buildCeloTransaction({ from, to, data, value: '0x1' }), /zero native-token value/);
  assert.throws(() => buildCeloTransaction({ from: 'bad', to, data }), /sender or destination is invalid/);
  assert.throws(() => buildCeloTransaction({ from, to, data: '0x123' }), /data is invalid/);
});

test('all wallet transaction sends use the last-moment Celo-bound helper', async () => {
  const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.equal((source.match(/eth_sendTransaction/g) || []).length, 1);
  assert.equal((source.match(/sendCeloTransaction\(/g) || []).length, 5);
});

test('wallet flow runner ignores overlapping calls until the first flow settles', async () => {
  const { createSingleFlightRunner } = await import('../public/transaction-guards.mjs');
  const run = createSingleFlightRunner();
  let release;
  let calls = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const first = run(async () => { calls += 1; await gate; });
  assert.equal(run.isActive(), true);
  assert.equal(await run(async () => { calls += 1; }), false);
  assert.equal(calls, 1);
  release();
  assert.equal(await first, true);
  assert.equal(run.isActive(), false);
  assert.equal(await run(async () => { calls += 1; }), true);
  assert.equal(calls, 2);
});

test('every wallet write is single-flight and quote release respects an active wallet step', async () => {
  const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  for (const action of ['approveUsdt', 'sendSwap', 'payRecipient', 'resetUsdtAllowance']) {
    assert.match(source, new RegExp(`runWalletAction\\(${action}\\)`));
  }
  assert.match(source, /if \(runWalletAction\.isActive\(\)\)/);
});


test('payout is bound to the same wallet that obtained the firm quote', () => {
  assert.equal(assertQuoteWallet(from, from.toUpperCase().replace('0X', '0x')), from);
  assert.throws(() => assertQuoteWallet(to, from), /wallet changed after this quote/);
  assert.throws(() => assertQuoteWallet(null, from), /connected wallet or quoted wallet is missing/);
});

test('recipient payout applies the quote-wallet guard and account changes invalidate settlement', async () => {
  const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(source, /assertQuoteWallet\(state\.account, state\.quote\?\.quote\?\.taker\)/);
  assert.match(source, /accountsChanged', \(\) => \{ state\.account = null; state\.settlementVerified = false;/);
});


test('all quote-bound wallet reads and sends reject an account switched after quote creation', async () => {
  const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const walletCheck = source.slice(source.indexOf('async function assertWallet()'), source.indexOf('async function sendCeloTransaction'));
  assert.match(walletCheck, /if \(state\.quote\) assertQuoteWallet\(accounts\[0\], state\.quote\.quote\?\.taker\)/);
  const connect = source.slice(source.indexOf('async function connectWallet()'), source.indexOf('async function post('));
  assert.match(connect, /if \(state\.quote\) assertQuoteWallet\(verifiedAccounts\[0\], state\.quote\.quote\?\.taker\)/);
  const changed = source.slice(source.indexOf("window.ethereum.on('accountsChanged'"), source.indexOf("window.ethereum.on('chainChanged'"));
  assert.match(changed, /\$\('approve-usdt'\)\.disabled = true/);
  assert.match(changed, /\$\('reset-usdt'\)\.disabled = true/);
});
