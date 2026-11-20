export function assertQuotedRecipient(currentRecipient, quotedRecipient) {
  const isAddress = (value) => typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);
  if (!isAddress(currentRecipient) || !isAddress(quotedRecipient)) {
    throw new Error('The recipient address is missing or invalid. Request a fresh quote.');
  }
  if (currentRecipient.toLowerCase() !== quotedRecipient.toLowerCase()) {
    throw new Error('Recipient changed after the quote. Request and review a fresh quote before paying.');
  }
  return currentRecipient;
}

export function appendEventTagToTransfer(calldata, tagSuffix) {
  if (typeof calldata !== 'string' || !/^0xa9059cbb[0-9a-fA-F]{128}$/.test(calldata)) {
    throw new Error('Only a standard ERC-20 transfer can be event-tagged here.');
  }
  if (typeof tagSuffix !== 'string' || !/^0x[0-9a-fA-F]+$/.test(tagSuffix) || tagSuffix.length % 2 !== 0) {
    throw new Error('The event attribution suffix is missing or invalid.');
  }
  return `${calldata}${tagSuffix.slice(2)}`;
}

export function appendEventTagToApproval(calldata, tagSuffix) {
  if (typeof calldata !== 'string' || !/^0x095ea7b3[0-9a-fA-F]{128}$/.test(calldata)) {
    throw new Error('Only a standard ERC-20 approve call can be event-tagged here.');
  }
  if (typeof tagSuffix !== 'string' || !/^0x[0-9a-fA-F]+$/.test(tagSuffix) || tagSuffix.length % 2 !== 0) {
    throw new Error('The event attribution suffix is missing or invalid.');
  }
  return `${calldata}${tagSuffix.slice(2)}`;
}


export function tokenTransferAmountTo(receipt, tokenAddress, recipient) {
  const isAddress = (value) => typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);
  if (!isAddress(tokenAddress) || !isAddress(recipient)) throw new Error('Invalid token transfer receipt check.');
  const topic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const recipientTopic = `0x${recipient.slice(2).toLowerCase().padStart(64, '0')}`;
  let total = 0n;
  for (const log of receipt?.logs || []) {
    if (typeof log?.address !== 'string' || log.address.toLowerCase() !== tokenAddress.toLowerCase()) continue;
    if (log.topics?.[0]?.toLowerCase() !== topic || log.topics?.[2]?.toLowerCase() !== recipientTopic) continue;
    if (typeof log.data !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(log.data)) continue;
    total += BigInt(log.data);
  }
  return total;
}
