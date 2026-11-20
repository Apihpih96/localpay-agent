import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAllowedLocalRequest } from './request-security.mjs';
import { pruneExpiredSessions } from './session-retention.mjs';
import { releaseTextileQuote } from './quote-release.mjs';
import { API, CHAIN_ID, TOKENS, validateIntent, validateFirmQuote, proofOfFundsTypedData, isAddress, parseUnits, requireAttributionCode } from './core.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4174);
const ATTRIBUTION_CODE = process.env.CELO_ATTRIBUTION_CODE?.trim() || null;
const pending = new Map();
const quotes = new Map();
const MAX_BODY = 16_384;

function json(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}
function fail(res, status, message) { json(res, status, { error: message }); }
async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > MAX_BODY) throw new Error('Request body is too large.');
  }
  try { return JSON.parse(body || '{}'); } catch { throw new Error('Request body must be valid JSON.'); }
}
async function callTextile(path, init) {
  const response = await fetch(`${API}${path}`, { ...init, signal: AbortSignal.timeout(75_000) });
  let body;
  try { body = await response.json(); } catch { throw new Error(`Textile returned an unreadable response (HTTP ${response.status}).`); }
  return { response, body };
}
function sameIntent(a, b) {
  return a.asset === b.asset && a.amount === b.amount
    && a.taker.toLowerCase() === b.taker.toLowerCase()
    && a.recipient.toLowerCase() === b.recipient.toLowerCase();
}
async function makeFirmRequest(intent, proof, attributionCode) {
  const request = {
    chainId: CHAIN_ID,
    sellToken: TOKENS.USDT.address,
    buyToken: intent.token.address,
    buyAmount: intent.amountUnits,
    taker: intent.taker,
    includeAttribution: true,
    builderCodes: [attributionCode],
  };
  if (proof) request.takerProof = proof;
  return callTextile('/rfq/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
}
async function onQuote(req, res) {
  const body = await readBody(req);
  const intent = validateIntent(body);
  const attributionCode = requireAttributionCode(ATTRIBUTION_CODE);
  let proof = null;
  if (body.challengeId || body.signature) {
    if (typeof body.challengeId !== 'string' || typeof body.signature !== 'string' || !/^0x[0-9a-fA-F]+$/.test(body.signature)) throw new Error('The signed quote challenge is incomplete.');
    const challenge = pending.get(body.challengeId);
    if (!challenge || challenge.expiresAt <= Date.now()) throw new Error('That quote challenge expired. Start a fresh quote.');
    if (!sameIntent(challenge.intent, body)) throw new Error('The signed quote challenge no longer matches this payout. Start a fresh quote.');
    pending.delete(body.challengeId);
    proof = { nonce: challenge.nonce, issuedAt: challenge.issuedAt, signature: body.signature };
  }

  let result;
  try { result = await makeFirmRequest(intent, proof, attributionCode); }
  catch {
    return fail(res, 502, 'Textile’s reply was interrupted. I can’t tell whether it created a live quote; don’t retry until the quote window has passed.');
  }
  if (!proof && result.response.status === 401 && result.body?.error?.details?.reason === 'proof_of_control_required') {
    const challengeId = randomUUID();
    const nonce = `0x${randomBytes(32).toString('hex')}`;
    const issuedAt = Date.now();
    pending.set(challengeId, { intent: { ...intent, amount: body.amount }, nonce, issuedAt, expiresAt: issuedAt + 60_000 });
    return json(res, 200, {
      needsProof: true,
      challengeId,
      expiresAt: new Date(issuedAt + 60_000).toISOString(),
      typedData: proofOfFundsTypedData({ wallet: intent.taker, nonce, issuedAt }),
    });
  }
  if (!result.response.ok) {
    const reason = result.body?.error?.details?.reason || result.body?.error?.message || result.body?.error || `HTTP ${result.response.status}`;
    return fail(res, result.response.status, `Textile could not prepare a quote: ${String(reason).slice(0, 240)}`);
  }
  if (result.body?.data?.status === 'no_quote') {
    return json(res, 200, { noQuote: true, reason: result.body.data.reason || 'No maker returned a usable quote.' });
  }

  const validated = validateFirmQuote(result.body, intent, Date.now(), attributionCode);
  const quoteId = randomUUID();
  const raw = result.body.data;
  quotes.set(quoteId, {
    rfqId: raw.rfqId,
    claimToken: raw.claimToken,
    intent: { asset: intent.asset, amount: body.amount, recipient: intent.recipient, taker: intent.taker },
    quote: validated.quote,
    transactions: validated.transactions,
    expiresAt: Date.parse(validated.quote.expiresAt),
    submittedHash: null,
  });
  json(res, 200, { quoteId, ...validated, recipient: intent.recipient, asset: intent.asset, attributionCode });
}
async function getQuote(req, res) {
  const body = await readBody(req);
  const entry = quotes.get(body.quoteId);
  if (!entry) return fail(res, 404, 'This local quote session is gone. Do not resubmit an old transaction; check its wallet receipt first.');
  let fetched;
  try { fetched = await callTextile(`/rfq/${encodeURIComponent(entry.rfqId)}`, { method: 'GET', headers: { 'X-Rfq-Claim': entry.claimToken } }); }
  catch { return fail(res, 502, 'Textile quote status is temporarily unavailable. Check again later; do not resend the swap.'); }
  const { response, body: result } = fetched;
  if (!response.ok) return fail(res, response.status, `Textile status is unavailable (HTTP ${response.status}).`);
  const data = result?.data || {};
  json(res, 200, { status: data.status || 'unknown', chainId: data.chainId ?? null, sellToken: data.sellToken ?? null, buyToken: data.buyToken ?? null, taker: data.taker ?? null, buyAmount: data.buyAmount ?? null, sellAmount: data.sellAmount ?? null, feeAmount: data.feeAmount ?? null, txHash: data.txHash ?? null });
}
async function reportSwap(req, res) {
  const body = await readBody(req);
  const entry = quotes.get(body.quoteId);
  if (!entry) return fail(res, 404, 'This local quote session is gone; check the transaction on Celo before taking any next step.');
  if (typeof body.txHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(body.txHash)) return fail(res, 400, 'A valid Celo transaction hash is required.');
  if (entry.submittedHash && entry.submittedHash.toLowerCase() !== body.txHash.toLowerCase()) return fail(res, 409, 'A different transaction hash is already associated with this quote.');
  // Textile's submit endpoint is idempotent for the same hash, so a repeat is safe after a lost response.
  entry.submittedHash = body.txHash;
  let result;
  try {
    result = await callTextile(`/rfq/${encodeURIComponent(entry.rfqId)}/submit`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'X-Rfq-Claim': entry.claimToken }, body: JSON.stringify({ txHash: body.txHash }),
    });
  } catch {
    return fail(res, 502, 'The swap receipt may be on Celo, but Textile did not confirm the report. Check the transaction and quote status; do not swap again.');
  }
  if (!result.response.ok) return fail(res, result.response.status, 'The swap receipt may be on Celo, but Textile did not confirm the report. Check status; do not swap again.');
  json(res, 200, { reported: true, status: result.body?.data?.status || 'submitted' });
}
async function cancelQuote(req, res) {
  const body = await readBody(req);
  const entry = quotes.get(body.quoteId);
  if (!entry) return fail(res, 404, 'This quote session is no longer available.');
  const result = await releaseTextileQuote(() => callTextile(`/rfq/${encodeURIComponent(entry.rfqId)}/cancel`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Rfq-Claim': entry.claimToken }, body: '{}',
  }));
  if (!result.ok) return fail(res, result.status, result.message);
  json(res, 200, { released: true });
}
async function preview(req, res) {
  const body = await readBody(req);
  const token = TOKENS[body.asset];
  if (!token || body.asset === 'USDT') throw new Error('Choose a supported local-currency token.');
  const amountUnits = parseUnits(body.amount, token.decimals);
  let result;
  try {
    result = await callTextile('/rfq/preview', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chainId: CHAIN_ID, sellToken: TOKENS.USDT.address, buyToken: token.address, buyAmount: amountUnits }),
    });
  } catch { return fail(res, 502, 'The indicative preview service did not reply. No quote or payment was created.'); }
  if (!result.response.ok) return fail(res, result.response.status, 'Textile could not provide an indicative preview.');
  const data = result.body?.data;
  if (data?.status !== 'preview') return json(res, 200, { noQuote: true, reason: data?.reason || 'No indicative preview is available.' });
  json(res, 200, { sellAmount: data.sellAmount, buyAmount: data.buyAmount, feeAmount: data.feeAmount, sampledAt: new Date().toISOString(), note: 'Indicative only—not a firm quote or a payment.' });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  if (!isAllowedLocalRequest(req, PORT)) return fail(res, 403, 'This local app only accepts requests from its own loopback origin.');
  pruneExpiredSessions(pending, quotes);
  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (req.method === 'GET' && url.pathname === '/api/config') {
      const attributionCode = ATTRIBUTION_CODE ? requireAttributionCode(ATTRIBUTION_CODE) : null;
      const tagSuffix = attributionCode ? (await import('@celo/attribution-tags')).toDataSuffix([attributionCode]) : null;
      return json(res, 200, { chainId: CHAIN_ID, attributionReady: Boolean(attributionCode), attributionCode, tagSuffix, tokens: Object.fromEntries(Object.entries(TOKENS).filter(([symbol]) => symbol !== 'USDT')) });
    }
    if (req.method === 'POST' && url.pathname === '/api/preview') return await preview(req, res);
    if (req.method === 'POST' && url.pathname === '/api/quote') return await onQuote(req, res);
    if (req.method === 'POST' && url.pathname === '/api/status') return await getQuote(req, res);
    if (req.method === 'POST' && url.pathname === '/api/report-swap') return await reportSwap(req, res);
    if (req.method === 'POST' && url.pathname === '/api/cancel') return await cancelQuote(req, res);
    if (req.method !== 'GET') { res.writeHead(405); return res.end('Method not allowed'); }
    const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/payout-guards.mjs': ['payout-guards.mjs', 'text/javascript; charset=utf-8'], '/transaction-guards.mjs': ['transaction-guards.mjs', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'], '/demo': ['demo.html', 'text/html; charset=utf-8'], '/demo.html': ['demo.html', 'text/html; charset=utf-8'], '/demo.js': ['demo.js', 'text/javascript; charset=utf-8'], '/demo-steps.mjs': ['demo-steps.mjs', 'text/javascript; charset=utf-8'], '/demo.css': ['demo.css', 'text/css; charset=utf-8'] };
    const file = files[url.pathname];
    if (!file) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': file[1] });
    res.end(await readFile(join(ROOT, 'public', file[0])));
  } catch (error) {
    fail(res, 400, error?.message || 'Request could not be completed.');
  }
});
server.listen(PORT, '127.0.0.1', () => console.log(`Local payout-agent prototype listening on http://127.0.0.1:${PORT}`));
