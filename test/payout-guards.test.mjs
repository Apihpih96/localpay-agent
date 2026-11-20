import test from 'node:test';
import assert from 'node:assert/strict';
import { assertQuotedRecipient, appendEventTagToApproval, appendEventTagToTransfer, tokenTransferAmountTo } from '../public/payout-guards.mjs';
import { encodeTransfer } from '../core.mjs';
import { fromDataSuffix, toDataSuffix } from '@celo/attribution-tags';

const quoted = '0x2222222222222222222222222222222222222222';
const EVENT_CODE = 'celo_a1b2c3d4e5f6';
const sameUppercase = '0x2222222222222222222222222222222222222222'.toUpperCase().replace('0X', '0x');

test('payout is bound to the address shown with the firm quote', () => {
  assert.equal(assertQuotedRecipient(quoted, quoted), quoted);
  assert.equal(assertQuotedRecipient(sameUppercase, quoted), sameUppercase);
  assert.throws(() => assertQuotedRecipient('0x3333333333333333333333333333333333333333', quoted), /changed after the quote/);
  assert.throws(() => assertQuotedRecipient(quoted, null), /missing or invalid/);
});


test('recipient transfer carries the event attribution suffix', () => {
  const transfer = encodeTransfer(quoted, '12500000');
  const suffix = toDataSuffix([EVENT_CODE]);
  const tagged = appendEventTagToTransfer(transfer, suffix);
  assert.ok(tagged.startsWith(transfer));
  assert.ok(fromDataSuffix(tagged).codes.includes(EVENT_CODE));
  assert.throws(() => appendEventTagToTransfer('0x1234', suffix), /standard ERC-20 transfer/);
  assert.throws(() => appendEventTagToTransfer(transfer, '0x'), /missing or invalid/);
});


test('settlement amount comes from matching token Transfer logs in the swap receipt', () => {
  const token = '0x1111111111111111111111111111111111111111';
  const recipient = '0x2222222222222222222222222222222222222222';
  const otherRecipient = '0x3333333333333333333333333333333333333333';
  const topic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const padded = (address) => `0x${address.slice(2).toLowerCase().padStart(64, '0')}`;
  const log = (address, to, amount) => ({ address, topics: [topic, padded(otherRecipient), padded(to)], data: `0x${BigInt(amount).toString(16).padStart(64, '0')}` });
  const receipt = { logs: [
    log(token, recipient, 125),
    log(token, recipient, 25),
    log(token, otherRecipient, 900),
    log('0x4444444444444444444444444444444444444444', recipient, 1000),
    { address: token, topics: [topic, padded(otherRecipient), padded(recipient)], data: '0xmalformed' },
  ] };
  assert.equal(tokenTransferAmountTo(receipt, token, recipient), 150n);
  assert.equal(tokenTransferAmountTo({ logs: [] }, token, recipient), 0n);
  assert.throws(() => tokenTransferAmountTo(receipt, 'invalid', recipient), /Invalid token transfer receipt/);
});


test('both exact approvals and zero resets carry the event attribution suffix', () => {
  const suffix = toDataSuffix([EVENT_CODE]);
  const spender = '1111111111111111111111111111111111111111'.toLowerCase().padStart(64, '0');
  const exact = `0x095ea7b3${spender}${BigInt(12500000).toString(16).padStart(64, '0')}`;
  const reset = `0x095ea7b3${spender}${'0'.repeat(64)}`;
  for (const approval of [exact, reset]) {
    const tagged = appendEventTagToApproval(approval, suffix);
    assert.equal(tagged.slice(0, approval.length).toLowerCase(), approval.toLowerCase());
    assert.ok(fromDataSuffix(tagged).codes.includes(EVENT_CODE));
  }
  assert.throws(() => appendEventTagToApproval('0x1234', suffix), /standard ERC-20 approve/);
  assert.throws(() => appendEventTagToApproval(exact, '0x'), /missing or invalid/);
});
