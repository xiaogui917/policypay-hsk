# PolicyPay on HSK — static demo frontend

`index.html` is a read-only, English-language snapshot of the six-scenario PolicyPay agent-payment demo on HSK Chain Testnet (chain 133). It presents the final policy session, invoice escrow states, all 17 successful demo transactions, and the six agent decisions. It uses no wallet, signing, browser RPC calls, external assets, or analytics.

## Regenerate `data.js`

The generator uses only the Python standard library. From `frontend/`, run:

```sh
python3 ../tools/gen_frontend_data.py
```

It reads only:

- `frontend/verified-facts.json`
- `agent/ledger/demo-run-2026-11-27.json`
- `agent/ledger/decisions.json`

Generation fails on missing or malformed hashes/addresses, a transaction count other than 17, any unsuccessful demo transaction, or a mismatch between the two decision ledgers. Regenerate and commit `data.js` whenever those sources change.

## Preview locally

From `frontend/`, run:

```sh
python3 -m http.server
```

Open the local URL printed by Python. The page also works directly through `file://` because `data.js` is loaded with a plain relative script tag.

## Deploy to GitHub Pages

Either configure the repository’s GitHub Pages source to publish the `frontend/` folder, or copy the contents of `frontend/` to `docs/` and publish `docs/`. Deploy `index.html`, `data.js`, and any intended source JSON/Markdown links together. No build step or runtime service is required.

## Independent read-only verification

These commands query HSK Chain Testnet from your terminal; the static page never executes them. Replace angle-bracket placeholders with the values shown on the relevant card.

```sh
cast call 0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D "session()(address,uint256,uint256,uint256,uint256,bool,bool)" --rpc-url https://testnet.hsk.xyz
cast call 0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D "remainingCap()(uint256)" --rpc-url https://testnet.hsk.xyz
cast call 0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D "isPayeeAllowed(address)(bool)" <payee> --rpc-url https://testnet.hsk.xyz
cast call 0x8B1b6B427d4164e6e206022878ac5bA27B289C11 "invoices(bytes32)(bytes32,address,uint256,uint256,uint256,uint256,uint8)" <invoiceId> --rpc-url https://testnet.hsk.xyz
cast call 0x87F0eBf4FC10AD8e69726900c97032456104751B "balanceOf(address)(uint256)" <address> --rpc-url https://testnet.hsk.xyz
curl -s -X POST https://testnet.hsk.xyz -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","method":"eth_getTransactionReceipt","params":["<tx hash>"],"id":1}'
```

The on-chain `remainingCap()` result is zero because the final session is revoked and inactive; the contract also returns zero for an expired session. This is distinct from the arithmetic `totalCap - spent` value shown on the Policy Card.

Deployment block numbers are recorded in `verified-facts.json` (all three contract deployments plus the mint and approveEscrow transactions landed in block 36267190, verified from the RPC transaction receipts). All demo transaction block numbers come from the demo ledger.
