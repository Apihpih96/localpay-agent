const isAddress = (value) => typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);

export function buildCeloTransaction({ from, to, data, value = '0x0' }) {
  if (!isAddress(from) || !isAddress(to)) throw new Error('Celo transaction sender or destination is invalid.');
  if (typeof data !== 'string' || !/^0x(?:[0-9a-fA-F]{2})+$/.test(data)) throw new Error('Celo transaction data is invalid.');
  let nativeValue;
  try { nativeValue = BigInt(value); } catch { throw new Error('Celo transaction native value is invalid.'); }
  if (nativeValue !== 0n) throw new Error('This flow only prepares token calls with zero native-token value.');
  return Object.freeze({ from, to, data, value: '0x0', chainId: '0xa4ec' });
}


export function assertQuoteWallet(currentAccount, quotedAccount) {
  if (!isAddress(currentAccount) || !isAddress(quotedAccount)) {
    throw new Error('The connected wallet or quoted wallet is missing. Request and review a fresh quote.');
  }
  if (currentAccount.toLowerCase() !== quotedAccount.toLowerCase()) {
    throw new Error('The connected wallet changed after this quote. Request and review a fresh quote before paying.');
  }
  return currentAccount;
}

export function createSingleFlightRunner() {
  let active = false;
  const run = async (action) => {
    if (active) return false;
    active = true;
    try {
      await action();
      return true;
    } finally {
      active = false;
    }
  };
  run.isActive = () => active;
  return run;
}
