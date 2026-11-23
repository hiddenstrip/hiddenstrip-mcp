import {
  DEFAULT_BASE_URL,
  NETWORKS,
  USDC,
  HIDDENSTRIP_PAY_TO,
  DEFAULT_MAX_ATOMIC,
  HARD_MAX_ATOMIC,
  DEFAULT_DAILY_CAP,
  DEFAULT_TIMEOUT_MS,
} from "./constants.js";
import { isAddress } from "viem";

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
    this.code = "wrapper_config_error";
  }
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const PRIVATE_KEY_RE = /^0x[0-9a-fA-F]{64}$/;

function normBaseUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new ConfigError("HIDDENSTRIP_BASE_URL is not a valid URL");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    throw new ConfigError("HIDDENSTRIP_BASE_URL must be http(s)");
  }
  return u.origin;
}

/**
 * Build the wrapper config from an env-like object. Never returns or echoes the
 * private key; it only reports whether one was supplied (`hasKey`), and keeps
 * the raw value in a non-enumerable property so JSON/inspect never print it.
 */
export function loadConfig(env = process.env) {
  const baseUrl = normBaseUrl((env.HIDDENSTRIP_BASE_URL || DEFAULT_BASE_URL).trim());
  const isDefaultBase = baseUrl === new URL(DEFAULT_BASE_URL).origin;

  const network = (env.HIDDENSTRIP_NETWORK || NETWORKS.BASE_MAINNET).trim();
  if (network !== NETWORKS.BASE_MAINNET && network !== NETWORKS.BASE_SEPOLIA) {
    throw new ConfigError(
      `HIDDENSTRIP_NETWORK must be ${NETWORKS.BASE_MAINNET} (default) or ${NETWORKS.BASE_SEPOLIA} (Base Sepolia, testing only)`,
    );
  }

  let maxAtomic = DEFAULT_MAX_ATOMIC;
  if (env.HIDDENSTRIP_MAX_ATOMIC !== undefined && String(env.HIDDENSTRIP_MAX_ATOMIC).trim() !== "") {
    const raw = String(env.HIDDENSTRIP_MAX_ATOMIC).trim();
    if (!/^[0-9]+$/.test(raw)) throw new ConfigError("HIDDENSTRIP_MAX_ATOMIC must be a whole number of USDC atomic units");
    maxAtomic = BigInt(raw);
    if (maxAtomic < 1n || maxAtomic > HARD_MAX_ATOMIC) {
      throw new ConfigError(`HIDDENSTRIP_MAX_ATOMIC must be between 1 and ${HARD_MAX_ATOMIC} ($1.00)`);
    }
  }

  let dailyCap = DEFAULT_DAILY_CAP;
  if (env.HIDDENSTRIP_DAILY_CAP !== undefined && String(env.HIDDENSTRIP_DAILY_CAP).trim() !== "") {
    const raw = String(env.HIDDENSTRIP_DAILY_CAP).trim();
    if (!/^[0-9]+$/.test(raw)) throw new ConfigError("HIDDENSTRIP_DAILY_CAP must be a whole number (0 = no cap)");
    dailyCap = Number(raw);
  }

  // Fail closed: the payTo pin is never dropped. Overriding HIDDENSTRIP_BASE_URL
  // keeps HiddenStrip's pinned payTo; a different payTo needs an explicit,
  // validated HIDDENSTRIP_EXPECTED_PAY_TO.
  let expectedPayTo = HIDDENSTRIP_PAY_TO.toLowerCase();
  let payToSource = "default_pin";
  const payToRaw = (env.HIDDENSTRIP_EXPECTED_PAY_TO || "").trim();
  if (payToRaw) {
    if (!ADDRESS_RE.test(payToRaw) || !isAddress(payToRaw, { strict: true })) {
      throw new ConfigError("HIDDENSTRIP_EXPECTED_PAY_TO must be a 0x-prefixed 20-byte address (EIP-55 checksum if mixed case)");
    }
    if (/^0x0{40}$/.test(payToRaw)) throw new ConfigError("HIDDENSTRIP_EXPECTED_PAY_TO must not be the zero address");
    expectedPayTo = payToRaw.toLowerCase();
    payToSource = "HIDDENSTRIP_EXPECTED_PAY_TO";
  }
  if (!ADDRESS_RE.test(expectedPayTo)) throw new ConfigError("payTo pin is missing or invalid");

  let timeoutMs = DEFAULT_TIMEOUT_MS;
  if (env.HIDDENSTRIP_TIMEOUT_MS) {
    const n = Number(env.HIDDENSTRIP_TIMEOUT_MS);
    if (!Number.isInteger(n) || n < 1000 || n > 300000) throw new ConfigError("HIDDENSTRIP_TIMEOUT_MS must be 1000-300000");
    timeoutMs = n;
  }

  const keyRaw = (env.HIDDENSTRIP_PAYER_PRIVATE_KEY || "").trim();
  if (keyRaw && !PRIVATE_KEY_RE.test(keyRaw)) {
    // Never include the value in the message.
    throw new ConfigError("HIDDENSTRIP_PAYER_PRIVATE_KEY is set but is not a 0x-prefixed 32-byte hex key");
  }

  const config = {
    baseUrl,
    readUrl: `${baseUrl}/v1/read`,
    isDefaultBase,
    network,
    asset: USDC[network].toLowerCase(),
    maxAtomic,
    dailyCap,
    expectedPayTo,
    payToSource,
    timeoutMs,
    hasKey: Boolean(keyRaw),
  };
  Object.defineProperty(config, "privateKey", { value: keyRaw || null, enumerable: false });
  return config;
}
