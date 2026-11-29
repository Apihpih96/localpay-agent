# LocalPay Agent — Textile FX payout prototype

A guided prototype for a user-confirmed Celo mainnet local-currency-token payout: indicative preview → firm Textile quote → tagged exact USDT allowance → tagged swap → Textile settlement check → separately tagged ERC-20 transfer to the named recipient.

This is not a general autonomous agent. Each transaction requires its own wallet confirmation. The app does not connect to a bank or verify off-chain delivery; it transfers an onchain token to the named address.

**Live demo:** [LocalPay offline walkthrough](https://apihpih96.github.io/localpay-agent/offline-demo.html) — hosted on GitHub Pages and self-contained; no wallet, quote, or network calls. The full wallet flow stays local-only (see Run locally).

## Status

This is a local prototype with an offline walkthrough and 31 passing local tests. ERC-8004 registration is live on Celo mainnet (agent ID 10180), but no live firm quote, swap, recipient payout or event registration has been completed. The static offline walkthrough is publicly hosted; the full wallet flow remains local-only.

## Run locally

Requirements: Node.js 20+ and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm demo
```

Open `http://127.0.0.1:4174` in a browser with an EIP-1193 wallet. The local server calls Textile's quote API; this keyless flow needs no API key. For the no-wallet walkthrough, open `public/offline-demo.html` directly or visit `/demo` while the local server is running.

## Safety and scope

- The transaction path is Celo mainnet only. Textile has no Celo testnet settlement in this prototype; firm quotes and swaps can use real USDT and cost gas. Do not treat the live flow as a test.
- The preview is read-only. A firm quote can reserve maker liquidity and expires at the time shown.
- Proof-of-funds signing, allowance reset, exact USDT approval, swap and recipient payout are separate wallet prompts. The app never stores a private key, signature or quote claim token on disk.
- Each wallet send rechecks the connected account and Celo mainnet immediately before opening the wallet. Every transaction includes Celo's chain ID. Overlapping wallet flows are serialized, preventing duplicate prompts; quote release is blocked while a wallet step is active.
- The exact USDT allowance is limited to the quoted debit and Textile's configured Celo reactor. If a nonzero allowance is too small, it must first be reset to zero in a separate transaction.
- When `CELO_ATTRIBUTION_CODE` is set to the exact code issued for this event, every transaction carries the Celo attribution suffix. The code is not hard-coded. The current event-issued value has not been verified. Until that exact code is configured locally, the app allows indicative previews only and fail-closes firm quotes and mainnet transactions.
- Recipient name/job are operator-entered and not independently verified or sent to Textile. The transfer address must match the firm quote; a changed address requires a fresh quote.
- After a swap, the recipient payout remains locked until Textile reports `filled`, the settlement matches the quote and transaction hash, and the confirmed receipt contains matching local-token transfer logs.
- Quote/session data is held in server memory, not persisted to disk. Proof challenges expire; quote recovery state is retained briefly. A server restart clears it. Check any already-submitted transaction in your wallet or a Celo explorer before taking another step.
- If Textile's swap-report reply is interrupted, only a report retry for the same transaction hash is allowed; the app never rebroadcasts the swap. If quote release is interrupted, the app reports the release as uncertain and uses the displayed expiry as fallback.
- The local server accepts loopback hosts only and rejects browser requests whose `Origin` does not match the local page.

## Tests and limits

`pnpm test` runs local fixture-based checks for amounts, quote validation, Celo transaction tagging, allowance and recipient guards, settlement receipt logs, wallet switching, single-flight wallet actions, quote-session cleanup, interrupted quote-release handling, the offline walkthrough and local HTTP routes. These tests establish local code behavior only; they do not establish live Textile availability, wallet signing, onchain success or event eligibility.

## Event readiness

The proposed target is the Stablecoin Corridors (Textile FX) track at [Agents Open for Business](https://www.loops.house/agents-open-for-business). A qualifying entry still needs its event enrollment/tag, a genuine paid job and independent recipient, a public repository, and the remaining official entry requirements. Enrollment issues the attribution tag; it must be wired into the app before any transaction intended to count. Do not claim a live payout or submission until the relevant steps are completed and verified.

The event attribution value is secret-like project configuration: enter it only in the local environment as `CELO_ATTRIBUTION_CODE`; never commit it or reuse a tag from another event.

ERC-8004 identity (registered): agent ID 10180 on Celo mainnet Identity Registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, registered 2026-11-29 16:55 UTC from wallet `0x465CE2143392B99d1420c0CD6d11ec9bAf586edE`; transaction https://celoscan.io/tx/0xec31be70917757712cc86710fa05148bc49efe39f4250bde64898bd784f5b777, block 84070554. Metadata is `registration/agent-registration.json` (pre-registration draft kept at `registration/agent-registration.pre-register.json`), also hosted at https://apihpih96.github.io/localpay-agent/agent-registration.json (`active: true`).
