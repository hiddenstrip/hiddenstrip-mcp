// Public facts about the live HiddenStrip service. None of these are secrets.
import { createRequire } from "node:module";

export const DEFAULT_BASE_URL = "https://hiddenstrip.com";

export const NETWORKS = Object.freeze({
  BASE_MAINNET: "eip155:8453",
  BASE_SEPOLIA: "eip155:84532",
});

// Circle USDC contract per network (compared case-insensitively).
export const USDC = Object.freeze({
  [NETWORKS.BASE_MAINNET]: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  [NETWORKS.BASE_SEPOLIA]: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
});

// The payTo address the live https://hiddenstrip.com 402 challenge advertises
// (observed 2026-11-23). It is always pinned, also when HIDDENSTRIP_BASE_URL is
// overridden; only an explicit, validated HIDDENSTRIP_EXPECTED_PAY_TO replaces it.
// /.well-known/x402 does not publish payTo, so it cannot be read there.
export const HIDDENSTRIP_PAY_TO = "0x8d9eeff132ec77e9c14c73e0f39b3bb14d9146cd";

export const DEFAULT_MAX_ATOMIC = 5000n; // $0.005 in USDC atomic units (6 decimals); anything above is refused
export const HARD_MAX_ATOMIC = 1000000n; // $1.00; config above this is refused
export const DEFAULT_DAILY_CAP = 100; // signed payments per process per UTC day; 0 = no cap
export const DEFAULT_TIMEOUT_MS = 60000;
export const USDC_DECIMALS = 6;
// Longest signed validity window (EIP-3009 validBefore = now + maxTimeoutSeconds)
// the wrapper will sign. HiddenStrip's own challenge uses 300.
export const MAX_TIMEOUT_SECONDS = 300;

// Sent on every request to HiddenStrip so server-side stats can group wrapper
// traffic (prefix "hiddenstrip-mcp/"). Contains no user or wallet data.
const pkg = createRequire(import.meta.url)("../package.json");
export const PACKAGE_VERSION = pkg.version;
export const USER_AGENT = `hiddenstrip-mcp/${PACKAGE_VERSION} (+https://hiddenstrip.com)`;
