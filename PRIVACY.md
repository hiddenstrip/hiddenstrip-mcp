# Privacy: hiddenstrip-mcp (DRAFT, not final)

> Draft written from the code at this commit. It is not legal advice and makes no
> claims beyond what the code does. Items marked **TODO (HiddenStrip)** need a decision
> or a fact we don't have.

## What this package is

`hiddenstrip-mcp` is a program you run yourself, on your own machine or host. It
has no HiddenStrip-run server and no account system, and it sends no telemetry or
analytics.

## What it sends, and where

The wrapper sends requests **only to the configured read URL**:
`https://hiddenstrip.com/v1/read` by default, or `<HIDDENSTRIP_BASE_URL>/v1/read`.
It does not follow redirects on either the unpaid or the paid request: any 3xx,
or a response from any other URL, is returned as an error (`redirect_refused`),
so nothing is signed for, and no payment signature is sent to, another host.
Outbound sockets are checked by `test/egress.test.js`, which records every
outbound socket the wrapper process opens during a paid read and a refused
payment; redirect handling is checked by `test/hardening.test.js`. An earlier
manual run against the live site (before the redirect fix) contacted only
`hiddenstrip.com:443`.

The x402 client in this package does **not** contact a blockchain or RPC node: for
the `exact` scheme it signs a USDC transfer authorization locally, and
HiddenStrip's payment facilitator submits it on-chain, server-side.

Per call it sends HiddenStrip:

- the `url` you asked to read, as JSON `{"url": "..."}`;
- for a paid call, a `PAYMENT-SIGNATURE` header holding a signed EIP-3009 USDC
  authorization: your **wallet address**, the amount, HiddenStrip's payTo, a random
  nonce, a validity window and the signature. Once settled, this transfer is
  public on the Base blockchain like any USDC transfer;
- HTTP headers: `content-type`, `accept`, and a fixed `user-agent` of
  `hiddenstrip-mcp/0.1.0 (+https://hiddenstrip.com)` (the
  version comes from `package.json`; it holds no user, key or wallet data and can't
  be overridden), plus standard headers Node's `fetch` adds itself.

HiddenStrip then fetches the page you asked for itself, from its own servers,
with the user-agent `HiddenStrip/0.1 (+https://hiddenstrip.com)`. The target site
sees HiddenStrip's request, not a connection from your machine.

What HiddenStrip does with that is covered by HiddenStrip's own privacy page
(draft: `safe-read-proposals/privacy-page-draft.md`; **TODO (HiddenStrip):** publish URL).

- **Retention** of request logs on HiddenStrip's side: **TODO (HiddenStrip)**, not
  decided or stated here.
- **Export or deletion** requests: **TODO (HiddenStrip)**, not decided or stated here.

## What it never sends or stores

- **Your private key.** It is read from `HIDDENSTRIP_PAYER_PRIVATE_KEY` (or an
  injected signer) and used only in memory to sign. It is never written to disk,
  logged, or included in errors or tool results. Tests grep all stdout, stderr and
  HTTP-mode responses for it.
- The wrapper writes no files and keeps no history. Its only state is an
  in-memory count of payments signed today, for the daily cap. It is per process:
  it resets when the process exits and at the UTC day boundary.
- Diagnostics go to stderr and include your **payer address** (not the key), the
  base URL and the guard settings.

## HTTP mode

`--http` serves MCP on `127.0.0.1` by default. Anyone who can reach it can read
pages **and spend your wallet**. A non-loopback bind needs `--allow-public` and
prints a warning. HiddenStrip does not host or see this endpoint.

## Your MCP client

The MCP client you connect this to (an editor, chat app or agent) sees the tool
inputs and results, including page text. Its privacy practices are its own.

## Contact

hello@hiddenstrip.com (the contact published in `/.well-known/x402`).
**TODO (HiddenStrip):** confirm this is the right privacy contact.
