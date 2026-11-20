import { toDataSuffix, fromDataSuffix } from '@celo/attribution-tags';

export const CHAIN_ID = 42220;
export const TEXTILE_REACTOR = '0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3';
export const API = 'https://api.textilecredit.com/v2';
export const TOKENS = Object.freeze({
  USDT: Object.freeze({ symbol: 'USDT', address: '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e', decimals: 6 }),
  cNGN: Object.freeze({ symbol: 'cNGN', address: '0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f', decimals: 6 }),
  IDRX: Object.freeze({ symbol: 'IDRX', address: '0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22', decimals: 2 }),
  wARS: Object.freeze({ symbol: 'wARS', address: '0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D', decimals: 18 }),
  wBRL: Object.freeze({ symbol: 'wBRL', address: '0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0', decimals: 18 }),
  wCOP: Object.freeze({ symbol: 'wCOP', address: '0x8a1D45e102e886510e891d2Ec656a708991e2D76', decimals: 18 }),
  wMXN: Object.freeze({ symbol: 'wMXN', address: '0x337E7456B420bD3481e7FA61fA9850343d610d34', decimals: 18 }),
});

export function isAddress(value) {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);
}

export function parseUnits(value, decimals) {
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) throw new Error('Enter a positive decimal amount.');
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > decimals) throw new Error(`This token supports at most ${decimals} decimal places.`);
  const result = BigInt(whole) * 10n ** BigInt(decimals) + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
  if (result <= 0n) throw new Error('Amount must be greater than zero.');
  return result.toString();
}

export function formatUnits(value, decimals, maxDigits = decimals) {
  const units = BigInt(value);
  const negative = units < 0n;
  const absolute = negative ? -units : units;
  const whole = absolute / 10n ** BigInt(decimals);
  const fraction = (absolute % 10n ** BigInt(decimals)).toString().padStart(decimals, '0').slice(0, maxDigits).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

export function validateIntent({ asset, amount, taker, recipient }) {
  const token = TOKENS[asset];
  if (!token || asset === 'USDT') throw new Error('Choose a supported local-currency token.');
  if (!isAddress(taker) || !isAddress(recipient)) throw new Error('Connect a wallet and enter a valid recipient address.');
  if (taker.toLowerCase() === recipient.toLowerCase()) throw new Error('Recipient must be a different wallet from the payer.');
  const amountUnits = parseUnits(amount, token.decimals);
  return { asset, token, amountUnits, taker, recipient };
}

export function proofOfFundsTypedData({ wallet, nonce, issuedAt }) {
  if (!isAddress(wallet) || !/^0x[0-9a-fA-F]{64}$/.test(nonce)) throw new Error('Invalid Textile proof challenge.');
  return {
    domain: { name: 'Textile Proof of Funds', version: '2', chainId: CHAIN_ID },
    types: { ProofOfFunds: [
      { name: 'purpose', type: 'string' },
      { name: 'wallet', type: 'address' },
      { name: 'chainId', type: 'uint256' },
      { name: 'nonce', type: 'bytes32' },
      { name: 'issuedAt', type: 'uint256' },
    ] },
    primaryType: 'ProofOfFunds',
    message: {
      purpose: 'Proves you control this wallet and its funds. Moves no funds and approves no transfer, trade or allowance.',
      wallet,
      chainId: CHAIN_ID,
      nonce,
      issuedAt,
    },
  };
}

export function requireAttributionCode(value) {
  const code = typeof value === 'string' ? value.trim() : '';
  if (!/^celo_[A-Za-z0-9]{1,64}$/.test(code)) {
    throw new Error('Set CELO_ATTRIBUTION_CODE to the exact code issued for this event before requesting a firm quote.');
  }
  try {
    const encoded = toDataSuffix([code]);
    if (!fromDataSuffix(encoded)?.codes.includes(code)) throw new Error('decode mismatch');
  } catch {
    throw new Error('The configured event attribution code could not be encoded. Check it against the value issued for this event.');
  }
  return code;
}

export function appendAttribution(calldata, attributionCode) {
  if (typeof calldata !== 'string' || !/^0x(?:[0-9a-fA-F]{2})+$/.test(calldata)) throw new Error('Textile returned invalid transaction data.');
  const code = requireAttributionCode(attributionCode);
  const existing = fromDataSuffix(calldata);
  const codes = existing?.codes ?? [];
  if (codes.includes(code)) return calldata;
  const suffix = toDataSuffix([...new Set([...codes, code])]);
  const tagged = `${calldata}${suffix.slice(2)}`;
  const decoded = fromDataSuffix(tagged);
  if (!decoded?.codes.includes(code)) throw new Error('Could not verify the Celo event attribution tag.');
  return tagged;
}

export function encodeApprove(spender, amount) {
  if (!isAddress(spender)) throw new Error('Invalid approval spender.');
  const value = BigInt(amount);
  if (value < 0n || value >= 1n << 256n) throw new Error('Invalid approval amount.');
  return `0x095ea7b3${spender.slice(2).toLowerCase().padStart(64, '0')}${value.toString(16).padStart(64, '0')}`;
}

export function decodeApprove(data) {
  if (typeof data !== 'string' || !/^0x095ea7b3[0-9a-fA-F]{128}$/.test(data)) throw new Error('Approval calldata is not a standard exact ERC-20 approve call.');
  return {
    spender: `0x${data.slice(34, 74)}`,
    amount: BigInt(`0x${data.slice(74, 138)}`).toString(),
  };
}

export function encodeAllowance(owner, spender) {
  if (!isAddress(owner) || !isAddress(spender)) throw new Error('Invalid allowance addresses.');
  return `0xdd62ed3e${owner.slice(2).toLowerCase().padStart(64, '0')}${spender.slice(2).toLowerCase().padStart(64, '0')}`;
}

export function encodeBalanceOf(owner) {
  if (!isAddress(owner)) throw new Error('Invalid wallet address.');
  return `0x70a08231${owner.slice(2).toLowerCase().padStart(64, '0')}`;
}

export function encodeTransfer(recipient, amount) {
  if (!isAddress(recipient)) throw new Error('Invalid payout recipient.');
  const value = BigInt(amount);
  if (value <= 0n || value >= 1n << 256n) throw new Error('Invalid payout amount.');
  return `0xa9059cbb${recipient.slice(2).toLowerCase().padStart(64, '0')}${value.toString(16).padStart(64, '0')}`;
}

export function validateFirmQuote(response, intent, now = Date.now(), attributionCode) {
  const code = requireAttributionCode(attributionCode);
  const data = response?.data;
  if (!data || data.status !== 'quoted') throw new Error(data?.reason ? `No firm quote: ${data.reason}.` : 'Textile did not return a firm quote.');
  const quote = data.quote;
  const txs = data.transactions;
  if (!quote || !txs?.approval || !txs?.swap) throw new Error('The response is missing required quote transactions.');
  if (String(quote.taker).toLowerCase() !== intent.taker.toLowerCase()) throw new Error('Quote is bound to a different wallet.');
  if (!isAddress(quote.reactor) || quote.reactor.toLowerCase() !== TEXTILE_REACTOR.toLowerCase()) throw new Error('Quote reactor is not Textile’s verified Celo reactor.');
  if ((quote.sellToken && quote.sellToken.toLowerCase() !== TOKENS.USDT.address.toLowerCase())
    || (quote.buyToken && quote.buyToken.toLowerCase() !== intent.token.address.toLowerCase())) throw new Error('Quote token pair does not match the requested Celo corridor.');
  if ((txs.approval.from && txs.approval.from.toLowerCase() !== intent.taker.toLowerCase())
    || (txs.swap.from && txs.swap.from.toLowerCase() !== intent.taker.toLowerCase())) throw new Error('Quote transaction is bound to a different wallet.');
  if (BigInt(quote.buyAmount) !== BigInt(intent.amountUnits) || BigInt(quote.buyAmount) <= 0n) throw new Error('Firm quote does not match the requested payout amount.');
  if (BigInt(quote.takerPays) <= 0n || BigInt(quote.feeAmount) < 0n) throw new Error('Quote debit or fee is invalid.');
  if (!Number.isFinite(Date.parse(quote.expiresAt)) || Date.parse(quote.expiresAt) <= now) throw new Error('Firm quote is already expired.');
  if (Number(txs.swap.chainId) !== CHAIN_ID || Number(txs.approval.chainId) !== CHAIN_ID) throw new Error('Quote is not for Celo mainnet.');
  if (String(txs.swap.to).toLowerCase() !== TEXTILE_REACTOR.toLowerCase()) throw new Error('Swap destination does not match Textile’s verified reactor.');
  if (String(txs.approval.to).toLowerCase() !== TOKENS.USDT.address.toLowerCase()) throw new Error('Approval does not target the sell token.');
  if (BigInt(txs.swap.value ?? '0') !== 0n || BigInt(txs.approval.value ?? '0') !== 0n) throw new Error('Unexpected native-token value in quote transaction.');
  const approval = decodeApprove(txs.approval.data);
  if (approval.spender.toLowerCase() !== String(quote.reactor).toLowerCase()) throw new Error('Approval spender does not match the quoted reactor.');
  if (BigInt(approval.amount) !== BigInt(quote.takerPays)) throw new Error('Approval is not capped at the exact quoted debit.');
  if (BigInt(quote.feeAmount) > BigInt(quote.takerPays)) throw new Error('Quote fee exceeds the total wallet debit.');
  const swap = { ...txs.swap, data: appendAttribution(txs.swap.data, code) };
  return {
    quote: {
      sellAmount: String(quote.sellAmount), buyAmount: String(quote.buyAmount), feeAmount: String(quote.feeAmount),
      takerPays: String(quote.takerPays), expiresAt: quote.expiresAt, reactor: quote.reactor, taker: quote.taker,
    },
    transactions: { approval: { ...txs.approval, from: intent.taker }, swap: { ...swap, from: intent.taker } },
  };
}

export function isTransferLogFor({ receipt, token, sender, recipient, amount }) {
  const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const topicAddress = (address) => `0x${address.slice(2).toLowerCase().padStart(64, '0')}`;
  return (receipt?.logs ?? []).some((log) =>
    String(log.address).toLowerCase() === token.toLowerCase()
    && String(log.topics?.[0]).toLowerCase() === transferTopic
    && String(log.topics?.[1]).toLowerCase() === topicAddress(sender).toLowerCase()
    && String(log.topics?.[2]).toLowerCase() === topicAddress(recipient).toLowerCase()
    && BigInt(log.data) === BigInt(amount));
}
