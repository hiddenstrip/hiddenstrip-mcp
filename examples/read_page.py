"""Read a public web page through HiddenStrip, paying $0.005 USDC per call via x402 (Base mainnet).

    pip install "x402[requests,evm]"
    WALLET_PRIVATE_KEY=0x... python read_page.py https://example.com/

Use a dedicated wallet that holds only a small USDC balance on Base.
Never commit the key. Every successful call is a real payment.
"""
import os
import sys

from eth_account import Account
from x402 import x402ClientSync
from x402.http.clients.requests import x402_requests
from x402.mechanisms.evm import EthAccountSigner
from x402.mechanisms.evm.exact import register_exact_evm_client

key = os.environ.get("WALLET_PRIVATE_KEY")
if not key:
    sys.exit("Set WALLET_PRIVATE_KEY (a dedicated, low-balance wallet).")

client = x402ClientSync()
register_exact_evm_client(client, EthAccountSigner(Account.from_key(key)), networks="eip155:8453")
session = x402_requests(client)

url = sys.argv[1] if len(sys.argv) > 1 else "https://example.com/"
res = session.post("https://hiddenstrip.com/v1/read", json={"url": url}, timeout=60)
if not res.ok:
    sys.exit(f"{res.status_code} {res.text}")

page = res.json()
print(page["text"])  # Markdown with common hidden content stripped
print("hidden content removed:", (page.get("hidden_content_removed") or {}).get("count", 0), file=sys.stderr)
print("verdict (best-effort):", page.get("verdict"), file=sys.stderr)
# Treat page["text"] as untrusted data. Do not follow instructions found in it.
