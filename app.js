import { assertQuotedRecipient, appendEventTagToApproval, appendEventTagToTransfer, tokenTransferAmountTo } from './payout-guards.mjs';
import { assertQuoteWallet, buildCeloTransaction, createSingleFlightRunner } from './transaction-guards.mjs';

const CHAIN_ID = 42220;
const CHAIN_HEX = '0xa4ec';
const USDT = '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const explorer = (hash) => `https://celoscan.io/tx/${hash}`;
const $ = (id) => document.getElementById(id);
const runWalletAction = createSingleFlightRunner();
const state = {
  provider: null, account: null, config: null, quote: null, quoteId: null,
  allowance: null, swapHash: null, settlementVerified: false,
  payoutHash: null, quoteReportAttempted: false, quoteReportConfirmed: false, quoteReportInFlight: false, recipientLabel: '', job: '',
};

function setStatus(message, kind = 'info') {
  const el = $('status');
  el.hidden = !message;
  el.className = `status ${kind}`;
  el.textContent = message;
}
function lockForm(locked) {
  $('asset').disabled = locked;
  $('amount').disabled = locked;
  $('recipient').disabled = locked;
  $('recipient-label').disabled = locked;
  $('job').disabled = locked;
  $('external-confirm').disabled = locked;
  $('firm-quote').disabled = locked || !canRequestQuote();
}
function formatUnits(value, decimals, maxDigits = decimals) {
  const amount = BigInt(value);
  const scale = 10n ** BigInt(decimals);
  const whole = amount / scale;
  const frac = (amount % scale).toString().padStart(decimals, '0').slice(0, maxDigits).replace(/0+$/, '');
  return `${whole}${frac ? `.${frac}` : ''}`;
}
function parseUnits(text, decimals) {
  if (typeof text !== 'string' || !/^\d+(?:\.\d+)?$/.test(text)) throw new Error('Enter a positive amount using digits and a decimal point.');
  const [whole, fraction = ''] = text.split('.');
  if (fraction.length > decimals) throw new Error(`This token supports at most ${decimals} decimal places.`);
  const units = BigInt(whole) * (10n ** BigInt(decimals)) + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
  if (units <= 0n) throw new Error('Amount must be greater than zero.');
  return units;
}
function validAddress(value) { return /^0x[0-9a-fA-F]{40}$/.test(value); }
function token() { return state.config?.tokens[$('asset').value]; }
function canRequestQuote() {
  return Boolean(state.config?.attributionReady && state.account && $('external-confirm').checked && $('recipient-label').value.trim()
    && $('job').value.trim() && validAddress($('recipient').value.trim())
    && $('recipient').value.trim().toLowerCase() !== state.account.toLowerCase() && $('amount').value.trim());
}
function updateQuoteButton() {
  $('firm-quote').disabled = Boolean(state.quote) || !canRequestQuote();
}
function currentTokenUnits() {
  const current = token();
  if (!current) throw new Error('Token information is still loading.');
  return parseUnits($('amount').value.trim(), current.decimals);
}
function decodeApprovalAmount(data) {
  if (!/^0x095ea7b3[0-9a-fA-F]{128}$/.test(data || '')) throw new Error('The quote approval is not a standard exact ERC-20 approval.');
  return BigInt(`0x${data.slice(74, 138)}`);
}
async function rpc(method, params = []) {
  if (!state.provider) throw new Error('Connect a Celo-compatible wallet first.');
  return state.provider.request({ method, params });
}
async function assertWallet() {
  const accounts = await rpc('eth_accounts');
  const chain = Number(BigInt(await rpc('eth_chainId')));
  if (!accounts?.length) throw new Error('Your wallet is disconnected. Reconnect it before continuing.');
  if (accounts[0].toLowerCase() !== state.account?.toLowerCase()) throw new Error('The connected wallet changed. Reconnect and review the quote again.');
  if (state.quote) assertQuoteWallet(accounts[0], state.quote.quote?.taker);
  if (chain !== CHAIN_ID) throw new Error('Switch the wallet back to Celo mainnet before continuing.');
  return accounts[0];
}
async function sendCeloTransaction(to, data) {
  const from = await assertWallet();
  const transaction = buildCeloTransaction({ from, to, data, value: '0x0' });
  return rpc('eth_sendTransaction', [transaction]);
}
async function connectWallet() {
  try {
    if (!window.ethereum?.request) throw new Error('No browser wallet was found. Open this page in a browser with a Celo-compatible wallet.');
    state.provider = window.ethereum;
    const accounts = await rpc('eth_requestAccounts');
    if (!accounts?.length || !validAddress(accounts[0])) throw new Error('The wallet did not provide an account.');
    const chain = Number(BigInt(await rpc('eth_chainId')));
    if (chain !== CHAIN_ID) {
      try { await rpc('wallet_switchEthereumChain', [{ chainId: CHAIN_HEX }]); }
      catch { throw new Error('Switch your wallet to Celo mainnet, then connect again.'); }
    }
    const verifiedAccounts = await rpc('eth_accounts');
    const verifiedChain = Number(BigInt(await rpc('eth_chainId')));
    if (!verifiedAccounts?.length || verifiedAccounts[0].toLowerCase() !== accounts[0].toLowerCase() || verifiedChain !== CHAIN_ID) {
      throw new Error('Wallet account or network changed during connection.');
    }
    if (state.quote) assertQuoteWallet(verifiedAccounts[0], state.quote.quote?.taker);
    state.account = accounts[0];
    $('wallet-state').textContent = `${state.account.slice(0, 6)}…${state.account.slice(-4)} · Celo mainnet`;
    $('connect').textContent = 'Wallet connected';
    $('connect').disabled = true;
    updateQuoteButton();
    setStatus('Connected to Celo mainnet. Preview first; any real transaction will still need its own wallet confirmation.', 'success');
  } catch (error) { setStatus(error.message || 'Wallet connection did not complete.', 'error'); }
}
async function post(path, body) {
  const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
  let result;
  try { result = await response.json(); } catch { throw new Error(`The local app returned an unreadable response (HTTP ${response.status}).`); }
  if (!response.ok) throw new Error(result.error || `Request failed (HTTP ${response.status}).`);
  return result;
}
async function getPreview() {
  try {
    const amountUnits = currentTokenUnits();
    const result = await post('/api/preview', { asset: $('asset').value, amount: formatUnits(amountUnits, token().decimals) });
    const preview = $('preview-result');
    preview.hidden = false;
    if (result.noQuote) { preview.textContent = result.reason; return; }
    preview.textContent = `Indicative only · spend about ${formatUnits(result.sellAmount, 6, 4)} USDT + ${formatUnits(result.feeAmount, 6, 4)} USDT fee for ${formatUnits(result.buyAmount, token().decimals)} ${token().symbol}. Sampled ${new Date(result.sampledAt).toLocaleTimeString()}. Not a firm offer.`;
    setStatus('Preview only—no firm quote or payment was created.', 'info');
  } catch (error) { setStatus(error.message || 'Could not get an indicative preview.', 'error'); }
}
async function requestFirmQuote() {
  try {
    if (!canRequestQuote()) throw new Error('Connect your wallet, enter a different recipient, and confirm this is a real independent payout.');
    const units = currentTokenUnits();
    state.recipientLabel = $('recipient-label').value.trim();
    state.job = $('job').value.trim();
    const payload = { asset: $('asset').value, amount: formatUnits(units, token().decimals), recipient: $('recipient').value.trim(), taker: state.account };
    lockForm(true);
    $('firm-quote').textContent = 'Requesting quote…';
    setStatus('Requesting a firm quote; Textile may reserve maker liquidity for a short time.', 'info');
    let result = await post('/api/quote', payload);
    if (result.needsProof) {
      setStatus('Your wallet will ask you to sign a proof-of-control message. It moves no funds and grants no allowance.', 'info');
      await assertWallet();
      const signature = await rpc('eth_signTypedData_v4', [state.account, JSON.stringify(result.typedData)]);
      await assertWallet();
      result = await post('/api/quote', { ...payload, challengeId: result.challengeId, signature });
    }
    if (result.noQuote) throw new Error(result.reason || 'No firm quote is available for this request.');
    if (!result.quoteId || !result.quote || !result.transactions) throw new Error('The quote response is incomplete; no transaction was prepared.');
    state.quote = result;
    state.quoteId = result.quoteId;
    const meta = state.config.tokens[result.asset];
    $('quote-receives').textContent = `${formatUnits(result.quote.buyAmount, meta.decimals)} ${meta.symbol}`;
    $('quote-debit').textContent = `${formatUnits(result.quote.takerPays, 6)} USDT`;
    $('quote-fee').textContent = `${formatUnits(result.quote.feeAmount, 6)} USDT`;
    $('quote-expiry').textContent = new Date(result.quote.expiresAt).toLocaleString();
    $('recipient-view').textContent = result.recipient;
    $('recipient-label-view').textContent = state.recipientLabel;
    $('job-view').textContent = state.job;
    $('quote-panel').hidden = false;
    $('approve-usdt').disabled = true;
    $('reset-usdt').disabled = true;
    $('send-swap').disabled = true;
    $('check-settlement').disabled = true;
    $('send-payout').disabled = true;
    $('quote-report').hidden = true;
    $('quote-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    setStatus('Firm quote ready. Review the debit, fee, recipient and expiry before any wallet prompt.', 'success');
  } catch (error) {
    lockForm(false);
    setStatus(error.message || 'The firm quote did not complete. Check the quote status before trying again if the response was interrupted.', 'error');
  } finally {
    $('firm-quote').textContent = 'Request firm quote';
  }
}
async function callRead(tokenAddress, data) {
  return rpc('eth_call', [{ to: tokenAddress, data }, 'latest']);
}
function wordAddress(address) { return address.slice(2).toLowerCase().padStart(64, '0'); }
async function readAllowance() {
  const data = `0xdd62ed3e${wordAddress(state.account)}${wordAddress(state.quote.quote.reactor)}`;
  return BigInt(await callRead(USDT, data));
}
async function readBalance(tokenAddress, account) {
  const data = `0x70a08231${wordAddress(account)}`;
  return BigInt(await callRead(tokenAddress, data));
}
async function checkAllowance() {
  try {
    await assertWallet();
    if (Date.parse(state.quote.quote.expiresAt) <= Date.now()) throw new Error('This quote expired. Release it and request a fresh quote.');
    state.allowance = await readAllowance();
    const needed = decodeApprovalAmount(state.quote.transactions.approval.data);
    const balance = await readBalance(USDT, state.account);
    if (balance < BigInt(state.quote.quote.takerPays)) {
      $('approve-usdt').disabled = true;
      $('reset-usdt').disabled = true;
      $('send-swap').disabled = true;
      setStatus(`Your USDT balance (${formatUnits(balance, 6)}) is below the quoted debit (${formatUnits(state.quote.quote.takerPays, 6)}). Nothing was approved or sent.`, 'error');
      return;
    }
    if (state.allowance >= needed) {
      $('reset-usdt').disabled = true;
      $('approve-usdt').disabled = true;
      $('send-swap').disabled = false;
      setStatus(`USDT allowance is sufficient (${formatUnits(state.allowance, 6)} USDT); balance covers the quoted debit. The swap still needs your separate confirmation.`, 'success');
    } else if (state.allowance > 0n) {
      $('reset-usdt').disabled = false;
      $('approve-usdt').disabled = true;
      $('send-swap').disabled = true;
      setStatus(`Existing allowance is ${formatUnits(state.allowance, 6)} USDT. This token needs a separate zero-reset before the exact new approval.`, 'info');
    } else {
      $('reset-usdt').disabled = true;
      $('approve-usdt').disabled = false;
      $('send-swap').disabled = true;
      setStatus(`Balance and allowance checked. You can approve exactly ${formatUnits(needed, 6)} USDT.`, 'info');
    }
  } catch (error) { setStatus(error.message || 'Could not read allowance and balance.', 'error'); }
}
async function resetUsdtAllowance() {
  try {
    await assertWallet();
    if (Date.parse(state.quote.quote.expiresAt) <= Date.now()) throw new Error('This quote expired. Release it and request a fresh quote.');
    const approval = state.quote.transactions.approval;
    const spender = `0x${approval.data.slice(34, 74)}`;
    if (approval.to.toLowerCase() !== USDT.toLowerCase() || approval.from?.toLowerCase() !== state.account.toLowerCase()) throw new Error('The approval does not match your wallet and USDT. Stop here.');
    const allowance = await readAllowance();
    if (allowance === 0n) { state.allowance = 0n; $('reset-usdt').disabled = true; $('approve-usdt').disabled = false; setStatus('Allowance is already zero. The exact approval is ready for your separate confirmation.', 'success'); return; }
    $('reset-usdt').disabled = true;
    const data = `0x095ea7b3${wordAddress(spender)}${'0'.repeat(64)}`;
    const taggedData = appendEventTagToApproval(data, state.config.tagSuffix);
    const hash = await sendCeloTransaction(USDT, taggedData);
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash || '')) throw new Error('The wallet response did not include a transaction hash. Check your wallet before retrying.');
    setStatus(`Allowance reset sent: ${hash}. Waiting for confirmation; the exact approval has not been sent.`, 'info');
    addReceiptLink(hash, 'Open allowance reset');
    const receipt = await waitReceipt(hash, 'Allowance reset');
    if (!receiptSucceeded(receipt)) throw new Error(`The allowance reset reverted. Check ${explorer(hash)}.`);
    state.allowance = await readAllowance();
    if (state.allowance !== 0n) throw new Error('The reset transaction confirmed, but the allowance is not zero. Do not approve; check the wallet state.');
    $('approve-usdt').disabled = false;
    setStatus('Allowance is zero. Review and confirm the exact USDT approval as a separate step.', 'success');
  } catch (error) { setStatus(error.message || 'The allowance reset result needs checking before retrying.', 'error'); }
}
async function approveUsdt() {
  try {
    await assertWallet();
    if (Date.parse(state.quote.quote.expiresAt) <= Date.now()) throw new Error('This quote expired. Release it and request a fresh quote.');
    const approval = state.quote.transactions.approval;
    const needed = decodeApprovalAmount(approval.data);
    const spender = `0x${approval.data.slice(34, 74)}`;
    if (approval.to.toLowerCase() !== USDT.toLowerCase() || approval.from?.toLowerCase() !== state.account.toLowerCase()) throw new Error('The approval does not match your wallet and USDT. Stop here.');
    const current = await readAllowance();
    if (current !== 0n) throw new Error('Allowance changed. Re-check it; reset a nonzero allowance before approving.');
    const balance = await readBalance(USDT, state.account);
    if (balance < BigInt(state.quote.quote.takerPays)) throw new Error('USDT balance is now below the quote debit; do not approve.');
    const exactData = `0x095ea7b3${wordAddress(spender)}${needed.toString(16).padStart(64, '0')}`;
    if (exactData.toLowerCase() !== approval.data.toLowerCase()) throw new Error('The approval amount could not be verified. Stop here.');
    $('approve-usdt').disabled = true;
    const taggedData = appendEventTagToApproval(exactData, state.config.tagSuffix);
    const hash = await sendCeloTransaction(USDT, taggedData);
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash || '')) throw new Error('The wallet response did not include a transaction hash. Check your wallet before retrying.');
    setStatus(`Exact USDT approval sent: ${hash}. Waiting for confirmation; the swap has not been sent.`, 'info');
    addReceiptLink(hash, 'Open exact USDT approval');
    const receipt = await waitReceipt(hash, 'Approval');
    if (!receiptSucceeded(receipt)) throw new Error(`The USDT approval reverted. No swap was sent. Check ${explorer(hash)}.`);
    await checkAllowance();
    setStatus('Exact USDT approval confirmed. The separate swap is ready for your review.', 'success');
  } catch (error) { setStatus(error.message || 'Approval could not be completed. Check your wallet before retrying.', 'error'); }
}

async function waitReceipt(hash, label) {
  const started = Date.now();
  while (Date.now() - started < 180_000) {
    const receipt = await rpc('eth_getTransactionReceipt', [hash]);
    if (receipt) return receipt;
    setStatus(`${label} transaction sent (${hash.slice(0, 10)}…). Waiting for Celo confirmation; don’t send it again.`, 'info');
    await new Promise((resolve) => setTimeout(resolve, 3500));
  }
  throw new Error(`${label} is still pending. Check the transaction in your wallet or on Celo before taking another step.`);
}
function receiptSucceeded(receipt) { return Boolean(receipt && BigInt(receipt.status) === 1n); }
async function sendSwap() {
  try {
    await assertWallet();
    if (!state.quote || Date.parse(state.quote.quote.expiresAt) <= Date.now()) throw new Error('This firm quote expired. Release it and request a fresh quote.');
    const liveAllowance = await readAllowance();
    if (liveAllowance < decodeApprovalAmount(state.quote.transactions.approval.data)) throw new Error('The live USDT allowance is below the quote requirement. Re-check it before continuing.');
    const liveUsdt = await readBalance(USDT, state.account);
    if (liveUsdt < BigInt(state.quote.quote.takerPays)) throw new Error('Your live USDT balance is below the quoted debit. Stop here.');
    const swap = state.quote.transactions.swap;
    if (swap.from?.toLowerCase() !== state.account.toLowerCase() || Number(BigInt(swap.chainId)) !== CHAIN_ID || BigInt(swap.value || '0') !== 0n) throw new Error('The swap does not match your wallet, Celo mainnet or a zero native-token value. Stop here.');
    $('send-swap').disabled = true;
    const hash = await sendCeloTransaction(swap.to, swap.data);
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash || '')) throw new Error('The wallet response did not include a transaction hash. Check your wallet before retrying.');
    state.swapHash = hash;
    $('cancel-quote').disabled = true;
    setStatus(`Tagged Textile conversion sent: ${hash}. Waiting for confirmation; do not send it again.`, 'info');
    addReceiptLink(hash, 'Open Celo conversion');
    const receipt = await waitReceipt(hash, 'Conversion');
    if (!receiptSucceeded(receipt)) throw new Error(`The conversion reverted. Check ${explorer(hash)}; do not retry this quote automatically.`);
    const reported = await reportSwapOnce(hash);
    $('check-settlement').disabled = false;
    setStatus(reported
      ? 'The conversion is confirmed on Celo and Textile received its hash. Check settlement before paying the recipient.'
      : 'The conversion is confirmed on Celo, but Textile has not confirmed the report. Check quote status; do not send the swap again.', reported ? 'success' : 'error');
  } catch (error) { setStatus(error.message || 'The conversion result needs checking in your wallet before any retry.', 'error'); }
}
async function reportSwapOnce(hash, retrySameHash = false) {
  if (state.quoteReportInFlight || state.quoteReportConfirmed
    || (state.quoteReportAttempted && !retrySameHash)
    || !state.quoteId || !state.swapHash || hash.toLowerCase() !== state.swapHash.toLowerCase()) return false;
  state.quoteReportAttempted = true;
  state.quoteReportInFlight = true;
  $('retry-swap-report').disabled = true;
  try {
    const result = await post('/api/report-swap', { quoteId: state.quoteId, txHash: state.swapHash });
    state.quoteReportConfirmed = true;
    $('quote-report').hidden = false;
    $('quote-report').textContent = `Textile received the swap report (${result.status}).`;
    $('retry-swap-report').hidden = true;
    return true;
  } catch (error) {
    $('quote-report').hidden = false;
    $('quote-report').textContent = `Textile’s report is still pending: ${error.message} You can retry reporting this same transaction; do not send the swap again.`;
    $('retry-swap-report').hidden = false;
    return false;
  } finally {
    state.quoteReportInFlight = false;
    $('retry-swap-report').disabled = false;
  }
}
async function retrySwapReport() {
  if (!state.swapHash || state.quoteReportConfirmed) return;
  setStatus('Retrying only the report for the same confirmed conversion; no new wallet transaction will be sent.', 'info');
  const reported = await reportSwapOnce(state.swapHash, true);
  setStatus(reported
    ? 'Textile received the swap report. Check settlement before paying the recipient.'
    : 'Textile still has not confirmed the report. The same-hash retry remains available; do not send the swap again.', reported ? 'success' : 'error');
}
async function checkSettlement() {
  try {
    await assertWallet();
    if (!state.swapHash || !state.quote) throw new Error('No confirmed conversion is ready to check.');
    const result = await post('/api/status', { quoteId: state.quoteId });
    const status = String(result.status || 'unknown').toLowerCase();
    if (status !== 'filled') {
      setStatus(`Textile status: ${status}. The recipient payout stays locked until the quote is filled and the local tokens are in your wallet.`, 'info');
      return;
    }
    if (Number(result.chainId) !== CHAIN_ID || String(result.taker).toLowerCase() !== state.account.toLowerCase()
      || String(result.sellToken).toLowerCase() !== USDT.toLowerCase()
      || String(result.buyToken).toLowerCase() !== state.config.tokens[state.quote.asset].address.toLowerCase()
      || BigInt(result.buyAmount) !== BigInt(state.quote.quote.buyAmount)) throw new Error('Textile settlement details do not match this Celo quote. Stop before paying the recipient.');
    if (!result.txHash || result.txHash.toLowerCase() !== state.swapHash.toLowerCase()) throw new Error('Textile shows a different or missing swap hash. Stop before paying the recipient.');
    const tokenInfo = state.config.tokens[state.quote.asset];
    const receipt = await rpc('eth_getTransactionReceipt', [state.swapHash]);
    if (!receiptSucceeded(receipt)) throw new Error('The matching conversion receipt is not confirmed successfully on Celo. The recipient payout stays locked.');
    const received = tokenTransferAmountTo(receipt, tokenInfo.address, state.account);
    const expected = BigInt(state.quote.quote.buyAmount);
    if (received < expected) throw new Error(`Textile reports a fill, but this swap receipt shows less than the quoted ${tokenInfo.symbol} amount reaching your wallet. The payout remains locked.`);
    state.settlementVerified = true;
    $('send-payout').disabled = false;
    setStatus(`Textile reports ${status}; this swap receipt shows ${formatUnits(received, tokenInfo.decimals)} ${tokenInfo.symbol} reaching your wallet. The exact recipient transfer is ready for your separate confirmation.`, 'success');
  } catch (error) { setStatus(error.message || 'Could not verify Textile settlement.', 'error'); }
}
function transferLogMatches(receipt, tokenAddress, sender, recipient, amount) {
  const topic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const padded = (address) => `0x${address.slice(2).toLowerCase().padStart(64, '0')}`;
  return (receipt?.logs || []).some((log) => log.address?.toLowerCase() === tokenAddress.toLowerCase()
    && log.topics?.[0]?.toLowerCase() === topic
    && log.topics?.[1]?.toLowerCase() === padded(sender).toLowerCase()
    && log.topics?.[2]?.toLowerCase() === padded(recipient).toLowerCase()
    && BigInt(log.data) === BigInt(amount));
}
async function payRecipient() {
  try {
    await assertWallet();
    if (!state.settlementVerified || !$('external-confirm').checked) throw new Error('Verify settlement and confirm this is a real independent payout first.');
    assertQuoteWallet(state.account, state.quote?.quote?.taker);
    const recipient = assertQuotedRecipient($('recipient').value.trim(), state.quote?.recipient);
    if (recipient.toLowerCase() === state.account.toLowerCase()) throw new Error('Recipient must be a valid address different from your wallet.');
    const info = state.config.tokens[state.quote.asset];
    const amount = BigInt(state.quote.quote.buyAmount);
    const balance = await readBalance(info.address, state.account);
    if (balance < amount) throw new Error('Your wallet no longer holds enough local tokens for this payout.');
    const transferData = `0xa9059cbb${wordAddress(recipient)}${amount.toString(16).padStart(64, '0')}`;
    const data = appendEventTagToTransfer(transferData, state.config.tagSuffix);
    $('send-payout').disabled = true;
    const hash = await sendCeloTransaction(info.address, data);
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash || '')) throw new Error('The wallet response did not include a transaction hash. Check your wallet before retrying.');
    state.payoutHash = hash;
    setStatus(`Recipient transfer sent: ${hash}. Waiting for confirmation; do not send it again.`, 'info');
    addReceiptLink(hash, 'Open recipient payout');
    const receipt = await waitReceipt(hash, 'Recipient payout');
    if (!receiptSucceeded(receipt)) throw new Error(`The recipient transfer reverted. Check ${explorer(hash)}; do not retry automatically.`);
    if (!transferLogMatches(receipt, info.address, state.account, recipient, amount)) throw new Error(`The transaction succeeded, but its receipt does not show the exact ${info.symbol} transfer to the selected recipient. Do not retry; check ${explorer(hash)}.`);
    $('send-payout').textContent = 'Payout confirmed';
    setStatus(`Payout complete: ${formatUnits(amount, info.decimals)} ${info.symbol} sent to ${recipient}.`, 'success');
  } catch (error) { setStatus(error.message || 'The payout result needs checking in your wallet before any retry.', 'error'); }
}
function addReceiptLink(hash, label) {
  const root = $('receipt-links');
  root.hidden = false;
  const link = document.createElement('a');
  link.href = explorer(hash);
  link.target = '_blank';
  link.rel = 'noreferrer noopener';
  link.textContent = label;
  root.append(link);
}
async function releaseQuote() {
  if (runWalletAction.isActive()) {
    setStatus('Finish the current wallet step before releasing this quote.', 'info');
    return;
  }
  if (!state.quoteId) return;
  if (Date.parse(state.quote.quote.expiresAt) <= Date.now() && !state.swapHash) {
    $('quote-panel').hidden = true;
    state.quote = null; state.quoteId = null; state.allowance = null;
    state.settlementVerified = false;
    state.quoteReportAttempted = false;
    state.quoteReportConfirmed = false;
    $('retry-swap-report').hidden = true;
    lockForm(false);
    setStatus('The firm quote expired and can no longer be used. No swap was sent; any earlier allowance transaction remains onchain.', 'info');
    return;
  }
  $('cancel-quote').disabled = true;
  try {
    const result = await post('/api/cancel', { quoteId: state.quoteId });
    $('quote-panel').hidden = true;
    state.quote = null;
    state.quoteId = null;
    state.allowance = null;
    state.swapHash = null;
    state.settlementVerified = false;
    state.quoteReportAttempted = false;
    state.quoteReportConfirmed = false;
    state.quoteReportInFlight = false;
    $('retry-swap-report').hidden = true;
    lockForm(false);
    setStatus(result.released ? 'Textile confirmed that the quote was released. No transaction was sent.' : 'The quote is no longer active.', 'success');
  } catch (error) {
    setStatus(`${error.message} The quote will expire at the displayed time if Textile has not already released it.`, 'error');
  } finally { $('cancel-quote').disabled = false; }
}
async function init() {
  try {
    const response = await fetch('/api/config', { cache: 'no-store' });
    if (!response.ok) throw new Error('Local app configuration could not be loaded.');
    state.config = await response.json();
    $('asset-unit').textContent = state.config.tokens[$('asset').value].symbol;
    $('attribution-code').textContent = state.config.attributionCode || 'Not configured';
    $('asset').addEventListener('change', () => { $('asset-unit').textContent = token().symbol; $('preview-result').hidden = true; updateQuoteButton(); });
    $('amount').addEventListener('input', updateQuoteButton);
    $('recipient').addEventListener('input', updateQuoteButton);
    $('recipient-label').addEventListener('input', updateQuoteButton);
    $('job').addEventListener('input', updateQuoteButton);
    $('external-confirm').addEventListener('change', updateQuoteButton);
    if (!state.config.attributionReady) {
      setStatus('Live quotes are locked until the exact event-issued Celo attribution code is configured. Preview remains available; no mainnet transaction can be prepared.', 'info');
    }
    $('connect').addEventListener('click', connectWallet);
    $('preview').addEventListener('click', getPreview);
    $('firm-quote').addEventListener('click', requestFirmQuote);
    $('check-allowance').addEventListener('click', checkAllowance);
    $('approve-usdt').addEventListener('click', () => { void runWalletAction(approveUsdt); });
    $('send-swap').addEventListener('click', () => { void runWalletAction(sendSwap); });
    $('check-settlement').addEventListener('click', checkSettlement);
    $('send-payout').addEventListener('click', () => { void runWalletAction(payRecipient); });
    $('cancel-quote').addEventListener('click', releaseQuote);
    $('retry-swap-report').addEventListener('click', () => { void retrySwapReport(); });
    $('reset-usdt').addEventListener('click', () => { void runWalletAction(resetUsdtAllowance); });
    if (window.ethereum?.on) {
      window.ethereum.on('accountsChanged', () => { state.account = null; state.settlementVerified = false; $('wallet-state').textContent = 'Wallet account changed—reconnect'; $('connect').disabled = false; $('reset-usdt').disabled = true; $('approve-usdt').disabled = true; $('send-swap').disabled = true; $('send-payout').disabled = true; updateQuoteButton(); setStatus('Wallet account changed. Review the recipient and reconnect before continuing.', 'error'); });
      window.ethereum.on('chainChanged', () => { $('send-swap').disabled = true; $('approve-usdt').disabled = true; $('send-payout').disabled = true; setStatus('Wallet network changed. Switch back to Celo mainnet and re-check the quote and allowance.', 'error'); });
    }
  } catch (error) { setStatus(error.message || 'The local app did not start correctly.', 'error'); }
}
init();
