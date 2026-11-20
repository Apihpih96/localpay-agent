export const DEMO_STEPS = Object.freeze([
  Object.freeze({ title: 'Name a real job', body: 'A supplier payout, with a named person or business outside the team. The walkthrough uses fictional sample details.', badge: 'SIMULATED · TASK' }),
  Object.freeze({ title: 'Preview the corridor', body: 'Show an indicative USDT-to-local-token estimate. No firm maker quote is requested in this walkthrough.', badge: 'SIMULATED · PREVIEW' }),
  Object.freeze({ title: 'Review a firm quote', body: 'In the real flow, a firm quote reserves liquidity and displays exact output, total USDT debit, fee and expiry. This example invents no live price.', badge: 'SIMULATED · NO QUOTE' }),
  Object.freeze({ title: 'Check exact allowance', body: 'Read the wallet’s USDT balance and Textile-reactor allowance. A real approval is limited to the quoted debit and needs its own wallet confirmation.', badge: 'SIMULATED · NO WALLET' }),
  Object.freeze({ title: 'Confirm tagged conversion', body: 'The real app would show a Textile conversion on Celo mainnet with the event attribution tag. This walkthrough signs and broadcasts nothing.', badge: 'SIMULATED · NO TRANSACTION' }),
  Object.freeze({ title: 'Verify settlement', body: 'The real flow waits for Textile’s filled status and checks the settled amount and swap hash before enabling a payout.', badge: 'SIMULATED · NO SETTLEMENT' }),
  Object.freeze({ title: 'Review the recipient transfer', body: 'A separate local-token transfer to the independent recipient requires its own wallet confirmation. This final step is only a clickable mock.', badge: 'SIMULATED · NO PAYMENT' }),
]);

export function stepAt(index) {
  if (!Number.isInteger(index) || index < 0 || index >= DEMO_STEPS.length) return null;
  return DEMO_STEPS[index];
}
