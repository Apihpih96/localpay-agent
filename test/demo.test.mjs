import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_STEPS, stepAt } from '../public/demo-steps.mjs';

test('offline walkthrough has explicit no-effect steps and a separate payout confirmation', () => {
  assert.equal(DEMO_STEPS.length, 7);
  assert.equal(stepAt(-1), null);
  assert.equal(stepAt(DEMO_STEPS.length), null);
  assert.match(stepAt(0).badge, /SIMULATED/);
  assert.match(stepAt(3).body, /own wallet confirmation/);
  assert.match(stepAt(4).body, /signs and broadcasts nothing/);
  assert.match(stepAt(6).body, /own wallet confirmation/);
  assert.match(stepAt(6).badge, /NO PAYMENT/);
});

test('offline walkthrough does not invent a live price or a real recipient', () => {
  const allCopy = DEMO_STEPS.map(({ title, body, badge }) => `${title} ${body} ${badge}`).join(' ');
  assert.match(allCopy, /fictional sample details/);
  assert.match(allCopy, /invents no live price/);
  assert.match(allCopy, /no transaction/i);
});


test('standalone mobile walkthrough is self-contained and offline', async () => {
  const html = await readFile(new URL('../public/offline-demo.html', import.meta.url), 'utf8');
  for (const step of DEMO_STEPS) assert.ok(html.includes(step.title), `missing step: ${step.title}`);
  assert.match(html, /SIMULATION ONLY/);
  assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)=["']https?:/i);
  assert.doesNotMatch(html, /\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/);
  assert.match(html, /Start walkthrough/);
});


test('README never presents a prior event attribution code as the current tag', async () => {
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  assert.doesNotMatch(readme, /celo_[a-f0-9]{12,}/i);
  assert.match(readme, /When `CELO_ATTRIBUTION_CODE` is set to the exact code issued for this event/);
  assert.match(readme, /current event-issued value has not been verified/);
});


test('ambiguous swap-report failure can retry only the same transaction hash', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(html, /id="retry-swap-report"[^>]*hidden>Retry swap report/);
  const css = await readFile(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(css, /\[hidden\]\s*\{\s*display:none\s*!important/);
  assert.match(app, /async function retrySwapReport\(\)/);
  assert.match(app, /reportSwapOnce\(state\.swapHash, true\)/);
  assert.match(app, /txHash: state\.swapHash/);
  assert.match(app, /do not send the swap again/);
  assert.doesNotMatch(app.slice(app.indexOf('async function retrySwapReport'), app.indexOf('function checkSettlement')), /sendSwap\(/);
});
