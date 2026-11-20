import test from 'node:test';
import assert from 'node:assert/strict';
import { pruneExpiredSessions, QUOTE_RECOVERY_RETENTION_MS } from '../session-retention.mjs';

test('prunes expired proof challenges while retaining quote recovery through its bounded window', () => {
  const pending = new Map([
    ['old', { expiresAt: 99 }],
    ['boundary', { expiresAt: 100 }],
    ['fresh', { expiresAt: 101 }],
    ['unknown-expiry', {}],
  ]);
  const quotes = new Map([
    ['past-window', { expiresAt: 100 - QUOTE_RECOVERY_RETENTION_MS - 1 }],
    ['boundary', { expiresAt: 100 - QUOTE_RECOVERY_RETENTION_MS }],
    ['still-recoverable', { expiresAt: 100 }],
    ['unknown-expiry', {}],
  ]);

  const result = pruneExpiredSessions(pending, quotes, 100);

  assert.deepEqual(result, { pendingRemoved: 2, quotesRemoved: 2 });
  assert.deepEqual([...pending.keys()], ['fresh', 'unknown-expiry']);
  assert.deepEqual([...quotes.keys()], ['still-recoverable', 'unknown-expiry']);
});
