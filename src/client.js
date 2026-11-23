import { x402Client, x402HTTPClient, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";
import { checkRequirement } from "./guards.js";
import { USDC_DECIMALS, USER_AGENT } from "./constants.js";

/** A failure the MCP tool returns as an error result. `code` is stable. */
export class ReadError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "ReadError";
    this.code = code;
    this.details = details;
  }
  toJSON() {
    return { error: this.code, message: this.message, ...this.details };
  }
}

export function formatUsd(atomic) {
  const a = BigInt(atomic);
  const base = 10n ** BigInt(USDC_DECIMALS);
  const whole = a / base;
  const frac = (a % base).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  return `$${whole}.${frac.length < 2 ? frac.padEnd(2, "0") : frac}`;
}

/** Build the caller's signer: an injected signer wins; else the env key; else null. */
export function resolveSigner(config, injected) {
  if (injected) {
    if (typeof injected.signTypedData !== "function" || typeof injected.address !== "string") {
      throw new ReadError("wrapper_config_error", "injected signer must have address and signTypedData()");
    }
    return injected;
  }
  if (!config.privateKey) return null;
  try {
    return privateKeyToAccount(config.privateKey);
  } catch {
    // Never echo the key or the underlying error (it may contain the input).
    throw new ReadError("wrapper_config_error", "HIDDENSTRIP_PAYER_PRIVATE_KEY could not be loaded as an EVM key");
  }
}

function summarizeAccepts(accepts = []) {
  return accepts.map((r) => ({
    scheme: r?.scheme,
    network: r?.network,
    asset: r?.asset,
    amount_atomic: r?.amount,
    price_usd: /^[0-9]+$/.test(String(r?.amount ?? "")) ? formatUsd(r.amount) : undefined,
    payTo: r?.payTo,
  }));
}

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 500) };
  }
}

/**
 * Request headers for HiddenStrip. Extra headers (the x402 payment header) are
 * applied first; the User-Agent is set last so nothing can override it.
 */
export function buildRequestHeaders(extra = {}) {
  const h = new Headers({ "content-type": "application/json", accept: "application/json" });
  for (const [k, v] of Object.entries(extra || {})) h.set(k, v);
  h.set("user-agent", USER_AGENT);
  return h;
}

/** Any redirect, or a response from a URL other than config.readUrl, is an error. */
function assertNoRedirect(res, config, { paid }) {
  const status = Number(res?.status);
  const isRedirect = res?.type === "opaqueredirect" || res?.redirected === true || (status >= 300 && status < 400);
  const wrongUrl = typeof res?.url === "string" && res.url !== "" && res.url !== config.readUrl;
  if (isRedirect || wrongUrl) {
    throw new ReadError(
      "redirect_refused",
      paid
        ? `HiddenStrip's paid response was a redirect or came from another URL; it was not followed and the payment was not resent`
        : `HiddenStrip's response was a redirect or came from another URL; it was not followed and nothing was signed`,
      { http_status: status || undefined, expected_url: config.readUrl, ...(paid ? { payment_settled: false } : {}) },
    );
  }
}

function serviceError(res, body, extra = {}) {
  const code = typeof body?.error === "string" && body.error ? body.error : `http_${res.status}`;
  const message = typeof body?.message === "string" ? body.message : `HiddenStrip returned HTTP ${res.status}`;
  const details = { http_status: res.status, ...extra };
  for (const k of ["render_note", "policy_note", "target_url", "reason"]) {
    if (body && typeof body[k] === "string") details[k] = body[k];
  }
  return new ReadError(code, message, details);
}

/**
 * Read one page through HiddenStrip, paying with the caller's own signer.
 * Guards run on the 402 challenge before anything is signed.
 */
export async function readPage(url, { config, signer = null, fetchImpl = globalThis.fetch, dailyCap }) {
  // redirect: "manual" on both hops: a 3xx is never followed, so the unpaid
  // request can't be steered to another origin's 402 and PAYMENT-SIGNATURE is
  // never forwarded anywhere but config.readUrl.
  const post = (headers = {}) =>
    fetchImpl(config.readUrl, {
      method: "POST",
      headers: buildRequestHeaders(headers),
      body: JSON.stringify({ url }),
      redirect: "manual",
      signal: AbortSignal.timeout(config.timeoutMs),
    });

  let res;
  try {
    res = await post();
  } catch (e) {
    throw new ReadError("network_error", `could not reach ${config.baseUrl}: ${e?.name === "TimeoutError" ? "timeout" : "request failed"}`);
  }
  assertNoRedirect(res, config, { paid: false });

  if (res.ok) return { data: await readJson(res), payment: null };
  if (res.status !== 402) throw serviceError(res, await readJson(res), { payment_settled: false });

  const body402 = await readJson(res);
  const http = new x402HTTPClient(new x402Client());
  let paymentRequired;
  try {
    paymentRequired = http.getPaymentRequiredResponse((n) => res.headers.get(n), body402);
  } catch {
    throw new ReadError("payment_challenge_invalid", "HiddenStrip returned 402 without a readable x402 challenge");
  }
  const accepts = Array.isArray(paymentRequired?.accepts) ? paymentRequired.accepts : [];
  const offered = summarizeAccepts(accepts);

  if (!signer) {
    const first = offered[0] || {};
    throw new ReadError(
      "payment_required_no_key",
      `HiddenStrip charges ${first.price_usd || "a fee"} per read (x402, ${first.network || "unknown network"}, USDC), and no payer wallet is configured, so nothing was paid. ` +
        "Set HIDDENSTRIP_PAYER_PRIVATE_KEY to your own wallet's key (or inject a signer) to pay per read.",
      { http_status: 402, x402_version: paymentRequired?.x402Version, accepts: offered },
    );
  }

  const verdicts = accepts.map((r) => checkRequirement(r, config));
  const index = verdicts.findIndex((v) => v.ok);
  if (index === -1) {
    throw new ReadError("payment_refused_by_guard", "the 402 challenge did not pass the wrapper's spend guards, so nothing was signed", {
      http_status: 402,
      reasons: verdicts.map((v) => v.reason),
      details: verdicts.map((v) => v.detail),
      accepts: offered,
    });
  }
  const selected = accepts[index];

  if (dailyCap && !dailyCap.tryReserve()) {
    throw new ReadError("payment_refused_by_guard", `daily cap reached (HIDDENSTRIP_DAILY_CAP=${config.dailyCap} signed payments per UTC day in this process)`, {
      http_status: 402,
      reasons: ["daily_cap_reached"],
    });
  }

  // The x402 client only ever sees the single guarded requirement; the policy
  // and the before-creation hook re-check it as defense in depth.
  const client = new x402Client()
    .register(config.network, new ExactEvmScheme(signer))
    .registerPolicy((_v, reqs) => reqs.filter((r) => checkRequirement(r, config).ok))
    .onBeforePaymentCreation(async (ctx) => {
      const r = ctx?.selectedRequirements;
      if (!r || !checkRequirement(r, config).ok) return { abort: true, reason: "guard_recheck_failed" };
    });
  const paidHttp = new x402HTTPClient(client);

  let headers;
  try {
    const payload = await paidHttp.createPaymentPayload({ ...paymentRequired, accepts: [selected] });
    headers = paidHttp.encodePaymentSignatureHeader(payload);
  } catch (e) {
    // Nothing was signed, so give the reserved daily-cap slot back.
    if (dailyCap && typeof dailyCap.release === "function") dailyCap.release();
    throw new ReadError("payment_signing_failed", "the x402 client could not create a payment for this challenge", {
      http_status: 402,
      cause: String(e?.message || "").slice(0, 200).replace(/0x[0-9a-fA-F]{64}/g, "[redacted]"),
    });
  }

  let paid;
  try {
    paid = await post(headers);
  } catch (e) {
    throw new ReadError("network_error", `paid request to ${config.baseUrl} failed: ${e?.name === "TimeoutError" ? "timeout" : "request failed"}`);
  }
  assertNoRedirect(paid, config, { paid: true });

  let receipt = null;
  const prHeader = paid.headers.get("payment-response");
  if (prHeader) {
    try {
      const d = decodePaymentResponseHeader(prHeader);
      receipt = { success: d.success, transaction: d.transaction, network: d.network, payer: d.payer, amount_atomic: selected.amount };
    } catch {
      receipt = { success: null, note: "PAYMENT-RESPONSE header present but unreadable" };
    }
  }

  const paidBody = await readJson(paid);
  if (paid.ok) return { data: paidBody, payment: receipt };
  if (paid.status === 402) {
    throw new ReadError("payment_failed", "HiddenStrip did not accept the payment; no page was returned", {
      http_status: 402,
      service_reason: typeof paidBody?.reason === "string" ? paidBody.reason : undefined,
      payment_settled: false,
    });
  }
  throw serviceError(paid, paidBody, { payment_settled: Boolean(receipt?.success) });
}
