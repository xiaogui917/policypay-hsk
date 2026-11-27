# PolicyPay on HSK

**Policy-enforced agent payments with escrow and on-chain decision audit — HSK Chain
Horizon Hackathon, Track 2 (Agent Payments & A2A Settlement).**

A payer gives an agent a **contract-enforced session key** (total cap, per-transaction
cap, payee whitelist, expiry, revocable). The agent reads invoice state on chain,
decides approve / reject / dispute, pays through escrow, and logs every decision as
a `decisionHash` on chain — including rejections. A payment is released only after
delivery confirmation or the end of a 3-day challenge period; disputes and timeouts
refund to the vault.

- Deployed and demonstrated on the **HSK Chain testnet (chain 133)** — no mainnet,
  no real funds, no wallet connection needed to review it.
- Builder ID: `u_8ee495eb96a4c4` · Submission deadline: **2026-12-03 12:00 HKT**
- Demo evidence: **17 real testnet transactions, all successful** (6 scenarios),
  **49 Foundry tests passing**, **20-item testnet smoke run passing**, contracts
  **audited twice (second round PASS: 0 High, 0 Medium)**, relayer + generator
  **reviewed to R5 PASS (0 High, 0 Medium, 0 Low)** — see
  `docs/audit-hsk-r5-gemini.md`.

## Demo at a glance

| Item | Value |
|---|---|
| Settlement token | MockToken `tUSDP` (6 decimals, demo-only, no value) — `0x87F0eBf4FC10AD8e69726900c97032456104751B` |
| PolicyVault | `0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D` |
| InvoiceEscrow | `0x8B1b6B427d4164e6e206022878ac5bA27B289C11` |
| Demo session | total cap 80.00 tUSDP · per-tx cap 40.00 tUSDP · whitelist: payee only · 30-day expiry · **revoked at end of demo (scenario S6)** |
| Session spent | 20.00 tUSDP (D1 10.00 + D5 10.00) |
| Payee received | 10.00 tUSDP (D1 released; D5 refunded after dispute) |
| Vault balance at demo end | 99,950.00 tUSDP |
| Testnet HSK used | 0.1 HSK from the faucet covered deployment + smoke + demo; audit demo rounds used more (deployer left ~0.003 HSK, agent ~0.0028 HSK, verified 2026-11-27 11:52 HKT; faucet re-claim available after 2026-11-28 03:20 HKT) |

Amounts in tUSDP base units (6 decimals): 10,000,000 = 10.00 tUSDP.

## Architecture

```mermaid
flowchart LR
    Payer["Payer (owner)"] -->|fund 100,000 tUSDP| Vault["PolicyVault"]
    Payer -->|createSession: caps + whitelist + expiry| Vault
    Agent["Agent relayer"] -->|read session / invoice state| Vault
    Agent -->|read invoice state| Escrow["InvoiceEscrow"]
    Agent -->|payInvoice (session key)| Vault
    Vault -->|fundInvoice| Escrow
    Agent -->|logDecision: decisionHash| Vault
    Payer -->|confirmDelivery / raiseDispute / resolveDispute| Escrow
    Escrow -->|release after confirmation or challenge| Payee["Payee"]
    Escrow -->|refund on dispute / timeout| Vault
```

Components:

- `project/` — Foundry project. `PolicyVault.sol` (session keys, caps, whitelist,
  revoke, decision log), `InvoiceEscrow.sol` (invoice lifecycle Open → Funded →
  Released / Refunded / Disputed / Cancelled, 3-day challenge period),
  `mocks/MockToken.sol` (demo tUSDP). Contracts are byte-identical to the Aevum
  PolicyPay originals, which passed two Gemini audit rounds.
- `agent/` — Node + TypeScript + viem relayer. Reads invoice JSON, checks nine
  on-chain conditions in a fixed order, executes `payInvoice` then `logDecision`,
  writes a decision ledger. See `agent/README.md`.
- `frontend/` — Pure static demo page (no wallet, no signing, no network calls):
  policy card, invoice flow, agent decision flow. Every item shows its real tx hash,
  explorer link, and the exact command to re-verify it. See `frontend/README.md`.

## Deployed contracts (HSK testnet, chain 133)

Deployed 2026-11-27 03:23–03:26 HKT. Full record: `project/DEPLOY.md` §9.

| Contract | Address | Deploy tx |
|---|---|---|
| MockToken (tUSDP) | `0x87F0eBf4FC10AD8e69726900c97032456104751B` | [0x78392284…](https://testnet-explorer.hskchain.net/tx/0x783922843b49769f83610c4f35eaac3e01c41edafe295dc96765765eb05e61ca) |
| PolicyVault | `0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D` | [0x75fe7c67…](https://testnet-explorer.hskchain.net/tx/0x75fe7c677621056de2f9343f7afa20fdbf5f0ceedee3872766832d8a70f6b175) |
| InvoiceEscrow | `0x8B1b6B427d4164e6e206022878ac5bA27B289C11` | [0xca53b726…](https://testnet-explorer.hskchain.net/tx/0xca53b726511384bdc1139083d66290e3c329bd144cfa6451532f5f704904d669) |

## Demo scenarios (all real testnet transactions)

Demo run 2026-11-27 03:52–03:53 HKT, 17 transactions, all `status = success`.
Full ledger: `agent/ledger/demo-run-2026-11-27.json` and `agent/ledger/decisions.json`.
Interactive view: `frontend/index.html`.

| # | Scenario | Expected | Result | Key transactions |
|---|---|---|---|---|
| S1 | Normal escrow release | outcome 0 APPROVED | D1 Released, payee +10.00 tUSDP | [createInvoice](https://testnet-explorer.hskchain.net/tx/0x88273ac90edc441da5b8775e4c95f8b76aa18c3abbfb7a6d97c16839636b5d5c) · [payInvoice](https://testnet-explorer.hskchain.net/tx/0x1e091b73ffaa5b701c398e209798c29719e2f8059e619ef0502875593725d857) · [logDecision](https://testnet-explorer.hskchain.net/tx/0xae5e79905c0b95c47602bee68d55a53bc657ff6d8d6030c2884b9706b8137d90) · [confirmDelivery](https://testnet-explorer.hskchain.net/tx/0xbfa1f09922ef4c8e0511589f0d3e96c448aa91f2da7bd32f0a25bf96308d4a4b) |
| S2 | Over per-tx cap rejected | outcome 1 | D2 stays Open, no payment, decision logged on chain | [createInvoice](https://testnet-explorer.hskchain.net/tx/0x4060c19f2505b3943729a71a1505ce60a3d6bda97bfa433660fab2590750dee8) · [logDecision](https://testnet-explorer.hskchain.net/tx/0x420f62f58535e916960b2a90b2b10331abb24e39bc07363d3d79b1db39bf02bf) |
| S3 | Non-whitelisted payee rejected | outcome 3 | D3 stays Open, no payment, decision logged on chain | [createInvoice](https://testnet-explorer.hskchain.net/tx/0x2bfdab0af3d8b20c3a46bb3416f5f997712bfdbabdd0c4b1a4b0f36144ccf90a) · [logDecision](https://testnet-explorer.hskchain.net/tx/0xed99ee61c0a21984859c54d294228a2ab55c2e01925b0bb52e63e8a6698aa715) |
| S4 | Duplicate submission rejected | outcome 4 | Re-submitted D1 rejected, no double payment | [logDecision](https://testnet-explorer.hskchain.net/tx/0x89998bbd21057ea9169238b7e43c8d87ccb2da32fa0a82e8fdd11bf591dfb31a) |
| S5 | Dispute → refund | outcome 0 then refund | D5 Refunded, vault balance recovered +10.00 tUSDP | [payInvoice](https://testnet-explorer.hskchain.net/tx/0x5a056510c1237d96bc0298bd01764a5d23beda58ddc1de80efc8e555651eb99b) · [logDecision](https://testnet-explorer.hskchain.net/tx/0xd73ee8f0d5c4ddf397700e05e711c3fe0ea00d8add410964eec13730096d5ccd) · [raiseDispute](https://testnet-explorer.hskchain.net/tx/0x2086351a20d68aa545d1e5f7d6084455a67aa1008c483b134d3879e86952e58b) · [resolveDispute(false)](https://testnet-explorer.hskchain.net/tx/0x1d5ef296045336a9b8a1b611e4559bc8a00a57513f24e749fc3b3e8604c62254) |
| S6 | Revoke blocks instantly | outcome 7 | Session revoked; relayer sent **zero** transactions for D6, decision recorded off chain only (logDecision would revert without a valid session) | [revokeSession](https://testnet-explorer.hskchain.net/tx/0x41ebba80cdd8002ca1a7d5385dd0fb5e70c98a3234b5f8812b7529a93e3ac080) · [createInvoice](https://testnet-explorer.hskchain.net/tx/0x864920c1f81fee509380a835cb94a8dc2f491fcd076b5d92f2efeb5385716ce7) |

Decision outcomes: `0 APPROVED · 1 exceeds per-tx cap · 2 exceeds total cap ·
3 not whitelisted · 4 duplicate · 5 expired · 6 insufficient vault balance ·
7 session invalid · 8 invoice not found`.

## Verify it yourself in 5 minutes

No wallet, no signing, no spending. You need only a browser and (for steps 3–4)
`cast` (Foundry) and `node`.

**1. Open the demo page** — `frontend/index.html` (double-click, or serve it:
`cd frontend && python3 -m http.server`). Pick any transaction and click its
explorer link: it is a real HSK testnet transaction.

**2. Re-read the session from the chain:**

```bash
cast call 0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D \
  "session()(address,uint256,uint256,uint256,uint256,bool,bool)" \
  --rpc-url https://testnet.hsk.xyz
# expect: agent 0x006F279A7F170f6438d52bb6bdb0e179877b7E0F, totalCap 80000000,
# perTxCap 40000000, expiry 1798314746, spent 20000000, revoked true, active false
cast call 0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D \
  "remainingCap()(uint256)" --rpc-url https://testnet.hsk.xyz
# expect: 0 — because the session is revoked (see note on the demo page)
```

**3. Re-read an invoice and a balance:**

```bash
cast call 0x8B1b6B427d4164e6e206022878ac5bA27B289C11 \
  "invoices(bytes32)(bytes32,address,uint256,uint256,uint256,uint256,uint8)" \
  0xb3e97f40fa43e5f4e347b917486c326cd56beb6589bd9112d50021ddc1f57e7f \
  --rpc-url https://testnet.hsk.xyz
# expect: D1, payee 0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d, amount 10000000,
# status 2 (Released)
cast call 0x87F0eBf4FC10AD8e69726900c97032456104751B \
  "balanceOf(address)(uint256)" 0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D \
  --rpc-url https://testnet.hsk.xyz
# expect: 99950000000 (vault tUSDP balance)
```

**4. Recompute a decision hash** (proves the on-chain `decisionHash` matches the
ledger exactly — same fields, sorted keys, compact JSON, keccak256):

```bash
cd agent && npm install && npm run build
node -e "const {computeDecisionHash}=require('./dist/relayer.js'); \
  const fs=require('fs'); \
  const d=JSON.parse(fs.readFileSync('ledger/decisions.json','utf8'))[0].decision; \
  const {decisionHash,...rest}=d; \
  console.log('match:', computeDecisionHash(rest)===decisionHash);"
# expect: match: true
# (decisionHash 0x087c4024f838985a0fe3047bf1d589f258c273515c9e2822932ab78852a239e4)
```

## Repository layout

```
.
├── README.md                 # this file
├── THREAT_MODEL.md           # threat model, audit history, residual risks
├── project/                  # Foundry contracts + deployment + smoke tests
│   ├── src/PolicyVault.sol / src/InvoiceEscrow.sol / src/mocks/MockToken.sol
│   ├── test/PolicyPay.t.sol  # 49 tests, incl. invariants
│   ├── script/DeployPolicyPay.s.sol  # chain-133-only deploy script
│   ├── DEPLOY.md             # deployment record + 20-item testnet smoke run
│   └── smoke-testnet.sh
├── agent/                    # TypeScript + viem relayer + decision ledger
│   ├── src/                  # relayer, demo runner, CLI
│   ├── ledger/               # decisions.json + demo-run-2026-11-27.json
│   └── README.md
├── frontend/                 # static demo page (GitHub Pages ready)
│   ├── index.html
│   ├── data.js               # generated from the real ledger — never hand-edited
│   ├── verified-facts.json   # deployment facts + snapshot values (sources cited)
│   └── README.md
├── tools/                    # frontend data generator (reproducibility)
│   └── gen_frontend_data.py  # rebuilds frontend/data.js from the ledger + RPC checks
└── docs/
    ├── audit-hsk-r5-gemini.md   # relayer + generator review, R5 PASS (0 High / 0 Medium / 0 Low)
    ├── demo-20261127.mp4        # 3-minute demo video (the 6 scenarios above)
    └── audits/
        ├── audit-round1-gemini.md  # Aevum PolicyPay round 1 (contract code)
        └── audit-round2-gemini.md  # Aevum PolicyPay round 2 (PASS, 0 High / 0 Medium)
```

## Deployment guide

**Contracts** (testnet only — the deploy script reverts on any chain other than
133 or 31337):

```bash
export PATH="$HOME/.foundry/bin:$PATH"
cd project
forge build && forge test        # 49 passed, 0 failed
# fund a fresh testnet keypair from https://faucet.hsk.xyz first (0.1 HSK per drip)
PRIVATE_KEY=$(python3 -c "import json;print(json.load(open('~/.secrets/hsk_test_keypair.json'))['private_key'])")
forge script script/DeployPolicyPay.s.sol --rpc-url hsk_testnet --broadcast --private-key "$PRIVATE_KEY"
```

**Agent demo** (replays the 6 scenarios on a fresh session; needs testnet HSK for
gas — the demo session in this repo is already revoked, so a new run creates a new
session):

```bash
cd agent && npm install && npm run build
export AGENT_PRIVATE_KEY="<testnet agent key>" PAYER_PRIVATE_KEY="<testnet payer key>"
npm run demo
```

**Frontend:** copy `frontend/` to GitHub Pages (Pages source = `frontend/`, or copy
to `docs/`). No build step, no secrets, no backend.

## Security model

- **Least privilege by construction.** The agent key can only spend within the
  session: total cap, per-tx cap, whitelist, expiry. It cannot change the policy,
  cannot withdraw, cannot touch other tokens. The owner can revoke instantly
  (one transaction) and the vault enforces it — S6 proves revocation blocks the
  very next invoice.
- **Escrow, not direct payment.** Approved funds sit in `InvoiceEscrow` until
  delivery is confirmed or the 3-day challenge period passes. Disputes and
  timeouts refund to the vault; refunds never restore spent cap (conservative
  accounting).
- **Every decision is auditable.** Approved decisions go on chain as
  `DecisionLogged(invoiceId, decisionHash, outcome)`; rejected decisions are
  logged the same way (except outcome 7, where no valid session exists for the
  log call to succeed — those are recorded off chain with the revert evidence).
  `decisionHash` is recomputable from the ledger (see step 4 above).
- **Audits.** Two Gemini audit rounds on the identical contract code: round 1
  found 2 High + 2 Medium (release/refund race, locked funds, expired-invoice
  handling, permit front-running); all four were fixed; round 2 re-review: **PASS,
  0 High, 0 Medium**, with 3 low/operational notes (see `THREAT_MODEL.md`).
  The HSK relayer + generator went through five further review rounds (R5:
  **PASS, 0 High, 0 Medium, 0 Low** — see `docs/audit-hsk-r5-gemini.md`).
- Full analysis, residual risks, and out-of-scope items: [`THREAT_MODEL.md`](THREAT_MODEL.md).

## How this maps to the judging criteria

The official page publishes no scoring weights — only that judges review for "a
fair, comprehensive evaluation" and that Demo selection looks at **completeness,
technical maturity, and innovation**, with bonus points for using officially
recommended products/frameworks. This is how the project addresses each:

| Published criterion | Where it is shown |
|---|---|
| **Completeness** | Working contracts + relayer + frontend + docs in one repo; end-to-end demo on testnet (fund → session → 6 scenarios → release/refund/revoke); deployment guide and 5-minute verification path; HSP position documented honestly (see Limitations). |
| **Technical maturity** | 49 Foundry tests incl. invariants; 19-item local smoke + 20-item testnet smoke, all passing; two audit rounds with the second PASS; every demo transaction receipt-checked and decision hash independently recomputed; no mock chain data anywhere — all tx hashes are real testnet records. |
| **Innovation** | Policy-as-a-session-key: caps, whitelist, expiry and revocation enforced by the vault, not by trusting the agent; rejections leave the same on-chain audit trail as approvals; the same contract pattern is a Payment Mandate enforcement layer (HSP-compatible direction). |
| Bonus: official products/frameworks | Built on the HSK Chain testnet with Foundry + viem (standard EVM stack). HSP API docs are not public — we emailed `hsp_hackathon@hashkey.com` for test credentials and documented the pure-on-chain route as the interim; HSP gateway integration is the stated next step, not a claimed one. |

## Limitations (stated plainly)

- **tUSDP is a demo-only token.** HSK testnet has no official stablecoin / test
  USDC (verified 2026-11-27); mainnet must use the official settlement token and
  the contracts + relayer must be re-audited against it.
- **HSP is not integrated yet.** No public HSP API docs exist; we asked for test
  credentials by email and built the pure-on-chain enforcement layer first. The
  vault is designed as the on-chain counterpart of an HSP Payment Mandate.
- **Contract verification on the explorer is best-effort** (not claimed as done);
  the repo ships source + ABI + deployment bytecode hashes for independent checks.
- **Time-locked paths are unit-tested only.** `releaseAfterChallenge` (3 days) and
  `refundAfterTimeout` need real elapsed time, so on testnet they are covered by
  Foundry `vm.warp` tests, not by live transactions.
- **Faucet drip is 0.1 HSK, not 1 HSK** as its button says (verified on chain).
- **Demo session is revoked.** That is the intended end state of scenario S6; a
  fresh demo run creates a new session.
- **Mainnet deployment is a post-selection step**, requires real HSK for gas, and
  is a decision for the team — it is not part of this submission.

## Links

- Competition: https://dorahacks.io/hackathon/hskchainseoul/detail
- HSK testnet explorer: https://testnet-explorer.hskchain.net
- HSK testnet RPC: https://testnet.hsk.xyz · Faucet: https://faucet.hsk.xyz
- Original PolicyPay (Aevum): contracts byte-identical; audit reports in
  `docs/audits/audit-round1-gemini.md` and `docs/audits/audit-round2-gemini.md`
  (Aevum project; the contract code is byte-identical).
