export const QUOTE_RECOVERY_RETENTION_MS = 24 * 60 * 60 * 1000;

// Challenges contain short-lived proof material; quote sessions retain claim tokens
// only through a limited recovery window after the upstream quote expires.
export function pruneExpiredSessions(pending, quotes, now = Date.now()) {
  let pendingRemoved = 0;
  let quotesRemoved = 0;

  for (const [id, challenge] of pending) {
    if (Number.isFinite(challenge?.expiresAt) && challenge.expiresAt <= now) {
      pending.delete(id);
      pendingRemoved += 1;
    }
  }

  for (const [id, quote] of quotes) {
    if (Number.isFinite(quote?.expiresAt)
      && quote.expiresAt + QUOTE_RECOVERY_RETENTION_MS <= now) {
      quotes.delete(id);
      quotesRemoved += 1;
    }
  }

  return { pendingRemoved, quotesRemoved };
}
