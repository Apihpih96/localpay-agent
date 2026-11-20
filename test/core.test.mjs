import test from 'node:test';
import assert from 'node:assert/strict';
import {
  API, CHAIN_ID, TOKENS, TEXTILE_REACTOR,
  appendAttribution, decodeApprove, encodeApprove, encodeAllowance, encodeBalanceOf,
  encodeTransfer, formatUnits, isTransferLogFor, parseUnits, proofOfFundsTypedData,
  validateFirmQuote, validateIntent, requireAttributionCode,
} from '../core.mjs';
import { fromDataSuffix } from '@celo/attribution-tags';

const taker = '0x1111111111111111111111111111111111111111';
const recipient = '0x2222222222222222222222222222222222222222';
const EVENT_CODE = 'celo_a1b2c3d4e5f6';
const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

function firmQuote(overrides = {}) {
  const intent = validateIntent({ asset: 'cNGN', amount: '12.5', taker, recipient });
  return {
    intent,
    response: { data: {
      status: 'quoted',
      quote: {
        sellAmount: '2100000', buyAmount: intent.amountUnits, feeAmount: '10000', takerPays: '2100000',
        expiresAt: new Date(Date.now() + 60_000).toISOString(), reactor: TEXTILE_REACTOR, taker,
        ...(overrides.quote || {}),
      },
      transactions: {
        approval: { to: TOKENS.USDT.address, data: encodeApprove(TEXTILE_REACTOR, '2100000'), value: '0', chainId: CHAIN_ID, ...(overrides.approval || {}) },
        swap: { to: TEXTILE_REACTOR, data: '0x12345678', value: '0', chainId: CHAIN_ID, ...(overrides.swap || {}) },
      },
    } },
  };
}

test('amount parsing preserves token precision and rejects unsafe values', () => {
  assert.equal(parseUnits('12.5', 6), '12500000');
  assert.equal(parseUnits('1.07', 2), '107');
  assert.equal(formatUnits('12500000', 6), '12.5');
  assert.throws(() => parseUnits('0', 6), /greater than zero/);
  assert.throws(() => parseUnits('-1', 6), /positive decimal/);
  assert.throws(() => parseUnits('1.001', 2), /at most 2/);
});

test('intent rejects unsupported assets, invalid addresses and self-payments', () => {
  assert.throws(() => validateIntent({ asset: 'USDT', amount: '1', taker, recipient }), /local-currency/);
  assert.throws(() => validateIntent({ asset: 'cNGN', amount: '1', taker: 'bad', recipient }), /valid recipient/);
  assert.throws(() => validateIntent({ asset: 'cNGN', amount: '1', taker, recipient: taker }), /different wallet/);
});

test('proof-of-funds challenge is Celo-bound and explicitly non-transactional', () => {
  const typed = proofOfFundsTypedData({ wallet: taker, nonce: `0x${'ab'.repeat(32)}`, issuedAt: 1_765_000_000_000 });
  assert.equal(typed.domain.chainId, CHAIN_ID);
  assert.equal(typed.domain.version, '2');
  assert.match(typed.message.purpose, /Moves no funds and approves no transfer/);
  assert.equal(typed.message.wallet, taker);
  assert.throws(() => proofOfFundsTypedData({ wallet: taker, nonce: '0x01', issuedAt: 1 }), /Invalid Textile/);
});

test('allowance and token calldata encode only the intended fields', () => {
  const encoded = encodeApprove(TEXTILE_REACTOR, '2100000');
  assert.equal(decodeApprove(encoded).spender.toLowerCase(), TEXTILE_REACTOR.toLowerCase());
  assert.equal(decodeApprove(encoded).amount, '2100000');
  assert.equal(encodeAllowance(taker, TEXTILE_REACTOR).slice(0, 10), '0xdd62ed3e');
  assert.equal(encodeBalanceOf(taker).slice(0, 10), '0x70a08231');
  assert.equal(encodeTransfer(recipient, '125').slice(0, 10), '0xa9059cbb');
  assert.throws(() => decodeApprove('0x095ea7b3'), /standard exact/);
  assert.throws(() => encodeTransfer(recipient, '0'), /Invalid payout/);
});

test('event attribution merges into one Celo suffix and is idempotent', () => {
  const tagged = appendAttribution('0x12345678', EVENT_CODE);
  assert.ok(fromDataSuffix(tagged).codes.includes(EVENT_CODE));
  assert.equal(appendAttribution(tagged, EVENT_CODE), tagged);
  assert.throws(() => appendAttribution('0x12345678'), /exact code issued/);
  assert.throws(() => requireAttributionCode('old_event_code'), /exact code issued/);
});

test('firm quote accepts exact Celo quote and tags swap data only', () => {
  const { intent, response } = firmQuote();
  const validated = validateFirmQuote(response, intent, Date.now(), EVENT_CODE);
  assert.equal(validated.quote.buyAmount, intent.amountUnits);
  assert.equal(validated.transactions.approval.from, taker);
  assert.equal(validated.transactions.swap.from, taker);
  assert.equal(validated.transactions.approval.data, response.data.transactions.approval.data);
  assert.ok(fromDataSuffix(validated.transactions.swap.data).codes.includes(EVENT_CODE));
});

test('firm quote rejects wrong reactor, wallet, network, allowance or output', () => {
  const good = firmQuote();
  assert.throws(() => validateFirmQuote({ data: { ...good.response.data, quote: { ...good.response.data.quote, reactor: recipient } } }, good.intent, Date.now(), EVENT_CODE), /verified Celo reactor/);
  assert.throws(() => validateFirmQuote({ data: { ...good.response.data, quote: { ...good.response.data.quote, taker: recipient } } }, good.intent, Date.now(), EVENT_CODE), /different wallet/);
  assert.throws(() => validateFirmQuote({ data: { ...good.response.data, transactions: { ...good.response.data.transactions, swap: { ...good.response.data.transactions.swap, chainId: 1 } } } }, good.intent, Date.now(), EVENT_CODE), /Celo mainnet/);
  const overApproval = { ...good.response, data: { ...good.response.data, transactions: { ...good.response.data.transactions, approval: { ...good.response.data.transactions.approval, data: encodeApprove(TEXTILE_REACTOR, '999999999') } } } };
  assert.throws(() => validateFirmQuote(overApproval, good.intent, Date.now(), EVENT_CODE), /exact quoted debit/);
  const wrongBuy = { ...good.response, data: { ...good.response.data, quote: { ...good.response.data.quote, buyAmount: '1' } } };
  assert.throws(() => validateFirmQuote(wrongBuy, good.intent, Date.now(), EVENT_CODE), /requested payout amount/);
});

test('firm quote rejects expired quotes and native-token value', () => {
  const good = firmQuote();
  const expired = { ...good.response, data: { ...good.response.data, quote: { ...good.response.data.quote, expiresAt: new Date(Date.now() - 1_000).toISOString() } } };
  assert.throws(() => validateFirmQuote(expired, good.intent, Date.now(), EVENT_CODE), /expired/);
  const value = { ...good.response, data: { ...good.response.data, transactions: { ...good.response.data.transactions, swap: { ...good.response.data.transactions.swap, value: '1' } } } };
  assert.throws(() => validateFirmQuote(value, good.intent, Date.now(), EVENT_CODE), /native-token value/);
});

test('payout receipt checker requires exact token, from, to and amount', () => {
  const amount = '0x7d';
  const padded = (address) => `0x${address.slice(2).toLowerCase().padStart(64, '0')}`;
  const receipt = { logs: [{ address: TOKENS.cNGN.address, topics: [transferTopic, padded(taker), padded(recipient)], data: amount }] };
  assert.equal(isTransferLogFor({ receipt, token: TOKENS.cNGN.address, sender: taker, recipient, amount: '125' }), true);
  assert.equal(isTransferLogFor({ receipt, token: TOKENS.cNGN.address, sender: taker, recipient, amount: '124' }), false);
  assert.equal(isTransferLogFor({ receipt, token: TOKENS.USDT.address, sender: taker, recipient, amount: '125' }), false);
});

test('protocol endpoints are fixed to Textile API', () => {
  assert.equal(API, 'https://api.textilecredit.com/v2');
  assert.equal(CHAIN_ID, 42220);
});
