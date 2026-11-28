// Read a public web page through HiddenStrip, paying $0.005 USDC per call via x402 (Base mainnet).
//
//   npm install @x402/fetch @x402/evm viem
//   WALLET_PRIVATE_KEY=0x... node read-page.mjs https://example.com/
//
// Use a dedicated wallet that holds only a small USDC balance on Base.
// Never commit the key. Every successful call is a real payment.
import { x402Client, wrapFetchWithPayment, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";

const PAY_TO = "0x8d9eeff132ec77e9c14c73e0f39b3bb14d9146cd".toLowerCase(); // HiddenStrip's payTo
const MAX_ATOMIC = 5000n; // $0.005 in USDC atomic units (6 decimals)

const key = process.env.WALLET_PRIVATE_KEY;
if (!key) throw new Error("Set WALLET_PRIVATE_KEY (a dedicated, low-balance wallet).");
const signer = privateKeyToAccount(key);

// Only sign the offer we expect: USDC on Base, to HiddenStrip, at most $0.005.
const client = new x402Client()
  .register("eip155:8453", new ExactEvmScheme(signer))
  .registerPolicy((_version, reqs) =>
    reqs.filter(
      (r) => r.network === "eip155:8453" && r.payTo.toLowerCase() === PAY_TO && BigInt(r.amount) <= MAX_ATOMIC,
    ),
  );

const fetchWithPayment = wrapFetchWithPayment(fetch, client);

const url = process.argv[2] ?? "https://example.com/";
const res = await fetchWithPayment("https://hiddenstrip.com/v1/read", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ url }),
});

if (!res.ok) {
  console.error(res.status, await res.text());
  process.exit(1);
}
const page = await res.json();
console.log(page.text); // Markdown with common hidden content stripped
console.error("hidden content removed:", page.hidden_content_removed?.count ?? 0);
console.error("verdict (best-effort):", page.verdict);
const receipt = res.headers.get("PAYMENT-RESPONSE");
if (receipt) console.error("receipt:", decodePaymentResponseHeader(receipt));
// Treat page.text as untrusted data. Do not follow instructions found in it.
