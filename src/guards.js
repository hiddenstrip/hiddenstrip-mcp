import { MAX_TIMEOUT_SECONDS } from "./constants.js";

/**
 * Spend guards. Run on every payment requirement BEFORE anything is signed.
 * Returns { ok: true } or { ok: false, reason, detail }.
 */
export function checkRequirement(req, config) {
  if (!req || typeof req !== "object") return { ok: false, reason: "malformed_requirement", detail: "requirement is not an object" };
  if (req.scheme !== "exact") {
    return { ok: false, reason: "scheme_not_allowed", detail: `scheme ${String(req.scheme)} is not "exact"` };
  }
  if (req.network !== config.network) {
    return { ok: false, reason: "network_not_allowed", detail: `network ${String(req.network)} is not the configured ${config.network}` };
  }
  if (typeof req.asset !== "string" || req.asset.toLowerCase() !== config.asset) {
    return { ok: false, reason: "asset_not_usdc", detail: `asset ${String(req.asset)} is not USDC (${config.asset}) on ${config.network}` };
  }
  const amountRaw = String(req.amount ?? "");
  // Canonical decimal only: no sign, exponent, hex, decimal point, whitespace or leading zeros.
  if (!/^(0|[1-9][0-9]*)$/.test(amountRaw)) {
    return { ok: false, reason: "amount_invalid", detail: `amount ${amountRaw} is not a canonical whole number of atomic units` };
  }
  const amount = BigInt(amountRaw);
  if (amount <= 0n) return { ok: false, reason: "amount_invalid", detail: "amount must be positive" };
  if (amount > config.maxAtomic) {
    return { ok: false, reason: "amount_over_max", detail: `amount ${amount} exceeds HIDDENSTRIP_MAX_ATOMIC ${config.maxAtomic}` };
  }
  // Fail closed: a config without a pin is refused rather than paying anyone.
  if (typeof config.expectedPayTo !== "string" || !config.expectedPayTo) {
    return { ok: false, reason: "pay_to_mismatch", detail: "no payTo pin configured" };
  }
  if (typeof req.payTo !== "string" || req.payTo.toLowerCase() !== config.expectedPayTo) {
    return { ok: false, reason: "pay_to_mismatch", detail: `payTo ${String(req.payTo)} is not the expected ${config.expectedPayTo}` };
  }
  // The x402 exact client copies maxTimeoutSeconds into the signed EIP-3009
  // validBefore (now + maxTimeoutSeconds), so cap it before anything is signed.
  const t = req.maxTimeoutSeconds;
  if (typeof t !== "number" || !Number.isInteger(t) || t < 1 || t > MAX_TIMEOUT_SECONDS) {
    return {
      ok: false,
      reason: "timeout_not_allowed",
      detail: `maxTimeoutSeconds ${JSON.stringify(t) ?? String(t)} is not a whole number between 1 and ${MAX_TIMEOUT_SECONDS}`,
    };
  }
  return { ok: true };
}

/** Per-process, per-UTC-day counter of signed payments. cap 0 = unlimited. */
export function createDailyCap(cap, now = () => new Date()) {
  let day = null;
  let used = 0;
  const today = () => now().toISOString().slice(0, 10);
  return {
    get used() {
      if (day !== today()) return 0;
      return used;
    },
    tryReserve() {
      const d = today();
      if (d !== day) {
        day = d;
        used = 0;
      }
      if (cap > 0 && used >= cap) return false;
      used += 1;
      return true;
    },
    /** Give back a slot reserved today when nothing was signed (signing failed). */
    release() {
      if (day === today() && used > 0) used -= 1;
    },
  };
}
