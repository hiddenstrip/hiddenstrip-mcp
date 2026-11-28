# Privacy: hiddenstrip-mcp

> Written from the code at this commit. It is not legal advice and makes no
> claims beyond what the code does. HiddenStrip's own practices are described at
> https://hiddenstrip.com/privacy.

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

What HiddenStrip does with that is covered by HiddenStrip's own privacy page at
https://hiddenstrip.com/privacy.

- **Retention** of request logs on HiddenStrip's side: each request can write two
  records. A detailed line is kept on the server's temporary storage and is
  deleted when the service restarts or is redeployed, which happens with every
  update. That line holds the time, a request ID, the method and path, the HTTP
  status, the response size and the processing time; a SHA-256 hash of the page
  URL (with any #fragment removed) and the page's host name, not the full URL; a
  hashed IP address (a SHA-256 hash of a secret value, the current month and the
  IP — not the raw IP); the user-agent string (first 256 characters) and, if
  sent, the host name of the Referer (no path or query) and an X-Client-Hint or
  X-Agent-Id header (first 128 characters); the page's content type and a short
  result summary; and, for paid calls, the paying wallet address, amount,
  payment nonce, transaction hash and whether the payment was verified and
  settled. The route in that line is a listed path, or other for anything else.
  A short summary is also written to the host's logs (the service runs on
  Render) and is kept under the host's own retention period, which HiddenStrip
  does not control. That summary holds the method, the route, the HTTP status, a
  coarse client type, a short name for the client software, whether a payment
  header was sent, the payment outcome, the x402 payment version if a payment
  header was sent, any error code, the reason a payment was rejected if one was,
  and how long the request took. For a server error it also holds the error type
  and the file and line in our code where it happened. Once a day the host's
  logs also get a counts summary, and if too many error-page lines arrive in a
  short time, a count of how many of those extra lines were not written. It does
  not hold IP addresses, payer addresses, the target page URL, or page content.
  HiddenStrip never logs page contents, the text it returns, the full page URL,
  raw IP addresses or payment signatures. Payment details (wallet, amount,
  transaction hash) appear in the temporary log line and are permanently public
  on the Base blockchain; HiddenStrip doesn't keep a separate payment database.
- **Export or deletion** requests: HiddenStrip keeps no accounts and no raw IP
  addresses, only hashes, so a log line usually can't be linked to a person. The
  paying wallet address appears in the temporary log line and is permanently
  public on the Base blockchain, which HiddenStrip can't change or delete.
  HiddenStrip doesn't keep a separate payment database. To ask what is held
  about you, or to ask for deletion of what can be deleted, write to
  hello@hiddenstrip.com.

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

hello@hiddenstrip.com (the contact published in `/.well-known/x402` and on
https://hiddenstrip.com/privacy). This is the address for privacy questions and
for export or deletion requests.
