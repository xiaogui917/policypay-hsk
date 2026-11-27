# Threat Model — PolicyPay on HSK

Scope: the PolicyPay contracts (`PolicyVault.sol`, `InvoiceEscrow.sol`,
`mocks/MockToken.sol`) and the TypeScript relayer in this repo, as deployed on the
HSK Chain **testnet (chain 133)** for the Horizon Hackathon. This is a demo threat
model: it describes the design as built and tested, the audit history, the residual
risks, and what must change before any mainnet use. Nothing in this document is a
promise about mainnet safety.

## 1. System and trust boundaries

**Components**

| Component | Trust assumption |
|---|---|
| `PolicyVault` | Holds all funds. Only `owner` (payer) can fund, create/revoke sessions, withdraw, rescue. Only the session `agentSigner` can spend, and only within the session policy. |
| `InvoiceEscrow` | Holds funds of approved invoices. Only `payer` can create/cancel/confirm/dispute; only the vault can fund an invoice; release/refund follow the state machine. |
| `MockToken` (tUSDP) | Demo-only ERC20 with public mint. Assumed to be a standard non-fee-on-transfer token with working EIP-2612 permit and EIP-3009 authorization. **No value.** |
| Relayer (off chain) | Holds the agent key. Makes decisions by reading chain state and submitting transactions. It is *untrusted for policy*: every limit is enforced by the vault, not by the relayer's goodwill. |
| HSK testnet (RPC, explorer, faucet) | Assumed live and honest for the demo. Testnet HSK and tUSDP have no value; a testnet reorg or faucet outage affects the demo only. |

**Roles and keys**

- `owner` / `payer` — deployer key `0x4a29…F2D` (test keypair, testnet only).
- `agentSigner` — relayer key `0x006F…7E0F` (test keypair, testnet only).
- `payee` — `0x831B…aF1d`. `attacker` (non-whitelisted) — `0x3006…AB7A`.
- All demo keys are single-use test keys. No real wallet, no main-agent key, and no
  team member's personal key is involved anywhere in this repo.

**Out of scope for this model:** the HSK chain itself (consensus, bridge, RPC
operator), the HSP gateway (not integrated — see §6), the DoraHacks platform, and
any future mainnet token (which must be re-assessed before use).

## 2. Assets

1. Vault funds (tUSDP) — the only asset with demo value.
2. Escrowed invoice funds — in-flight payments.
3. Session policy integrity — caps, whitelist, expiry; if bypassable, the agent
   key becomes an unlimited spender.
4. Decision audit trail — `DecisionLogged` events and `decisionHash` values; if
   forgeable or suppressible, accountability is lost.
5. Owner authority — session creation/revocation, withdrawal, rescue.

## 3. Threat actors

| Actor | Capability | Goal |
|---|---|---|
| Compromised agent key | Can call `payInvoice` / `logDecision` as the agent | Drain the vault beyond the intended policy |
| Compromised owner key | Full vault control | Steal funds, lock the payer out |
| Malicious / careless payee | Can receive funds, raise disputes, delay confirmation | Get paid without delivering; grief the payer |
| Malicious invoice submitter | Can present crafted invoices to the relayer | Trick the agent into approving a bad payment |
| Relayer operator / host compromise | Can feed the agent false chain state or alter decisions | Approve payments the chain state would reject; hide rejections |
| Front-runner / MEV | Sees pending transactions | Grief permit/authorization flows; reorder around challenge deadlines |
| Token-level attacker | Only relevant if the settlement token is hostile | Reentrancy, fee-on-transfer accounting drift, callback hooks |

## 4. Audit history (identical contract code)

The two contracts in this repo are **byte-identical** to the Aevum PolicyPay
originals, which went through two Gemini audit rounds.

**Round 1 — FAIL (2 High, 2 Medium, all with PoC reasoning):**

| ID | Finding | Fix applied |
|---|---|---|
| High-1 | `releaseAfterChallenge` vs `refundAfterTimeout` race: a malicious payee could front-run a timed-out refund and take escrowed funds. | The two windows are now strictly disjoint: release requires `block.timestamp >= challengeDeadline && <= dueTimestamp`; refund requires `block.timestamp > dueTimestamp`. `fundInvoice` also rejects funding past `dueTimestamp`. |
| High-2 | No withdrawal/rescue: funds could be permanently locked in the vault (revoked session, over-cap balance, refund inflow, wrong token). | Added `withdraw(to, amount)` and `rescueERC20(token_, to, amount)` (`onlyOwner`, `nonReentrant`; rescue refuses the vault token itself so the two paths cannot be confused). Neither reads session state, so the owner can recover idle funds in any session state. |
| Medium-1 | No way to cancel an unpaid invoice; `fundInvoice` did not check `dueTimestamp`, so a leaked agent key could force-pay stale invoices. | Added `cancelInvoice` (payer only, `Open` only, terminal `Cancelled` state; cancelled ids cannot be recreated) and a `dueTimestamp` check in `fundInvoice`. |
| Medium-2 | `fundWithPermit` front-running DoS and no plain `fund` fallback. | Added plain `fund(amount)`; `fundWithPermit` now calls `permit` only when allowance is insufficient and wraps it in `try/catch`, with `safeTransferFrom` as the enforcing fallback. |

**Round 2 — PASS (0 High, 0 Medium).** Re-review confirmed all four fixes and the
four recommended improvements (revoked/expired `remainingCap` → 0; re-creatable
sessions after expiry/revocation; `Ownable2Step` + renounce disabled; per-transaction
`forceApprove` instead of infinite allowance). Three low/operational notes remain —
see §5. Full reports: `docs/audits/audit-round1-gemini.md`,
`docs/audits/audit-round2-gemini.md` (copies kept in this repo; they reference the
Aevum chain, the contract code is the same).

**HSK relayer + generator review (R5) — PASS (0 High, 0 Medium, 0 Low).**
After the contracts were ported to HSK, the TypeScript relayer, CLI, demo
runner, ledger and the frontend data generator went through five review
rounds (R2–R5). The final round verified every fix on chain (fault-injection
re-runs of the demo, tamper tests against the generator, receipt-level
checks) and confirmed the contracts unchanged, the ledger intact, and no
fund-safety issue. Of its three non-blocking notes, two one-line items
(generator type checks, pending-payment log record) were fixed during the
P4 freeze and re-verified (tsc, generator offline re-run, tamper tests);
only the verifier coverage gap (Note-3) remains open — see
`docs/audit-hsk-r5-gemini.md`.

**Test coverage backing the audit:** 49 Foundry tests (incl. invariants, 256 runs /
128,000 calls), 19-item local anvil smoke run, 20-item testnet smoke run — all
passing. Time-locked paths (`releaseAfterChallenge`, `refundAfterTimeout`) are
covered by `vm.warp` unit tests only (they need real elapsed time on chain).

## 5. Threat-by-threat analysis

### 5.1 Agent key compromise — CONTAINED BY DESIGN

This is the central threat the system is built for. A leaked `agentSigner` key can
only:

- pay invoices whose payee is whitelisted, amount ≤ `perTxCap`, total spent ≤
  `totalCap`, before `expiry`, while the session is active and not revoked;
- log decisions (which creates an on-chain record of the abuse).

It cannot change the policy, withdraw, or pay a non-whitelisted address (the vault
reverts `NotPayee`). The payer's response is one transaction: `revokeSession()`.
The demo proves the enforcement end-to-end: S2 (over per-tx cap), S3 (non-whitelisted
payee), S4 (duplicate), and S6 (post-revoke attempt, outcome 7, zero relayer
transactions) all failed exactly as designed, and S6 shows revocation blocks the
very next invoice.

Residual: within the caps, a compromised agent key **can** still move up to
`totalCap` to a whitelisted payee. Mitigation is operational, not contractual:
keep `totalCap` / `perTxCap` small, keep sessions short-lived, monitor
`DecisionLogged` events, revoke on first suspicion. The demo session (80 / 40
tUSDP) is sized for demonstration, not for production.

### 5.2 Owner key compromise — FULL LOSS (accepted, testnet only)

The owner can fund, create sessions, revoke, `withdraw`, and `rescueERC20`. A
compromised owner key loses the vault. Mitigations in the design: `Ownable2Step`
(two-step transfer, no accidental renounce — `renounceOwnership` always reverts),
and `withdraw`/`rescueERC20` are `onlyOwner` + `nonReentrant` + `SafeERC20`.
There is deliberately no timelock or multisig in the demo contracts; a production
deployment should put the owner behind a multisig with a timelock. On testnet this
risk is accepted: the key is a fresh test keypair and the funds are valueless.

**Known operational note (audit round 2, Low-1):** after an `Ownable2Step` owner
rotation, `InvoiceEscrow.payer` (immutable) does not follow — the new owner cannot
call `createInvoice` / `confirmDelivery` / `resolveDispute` on the old escrow, and
the old payer keeps those rights. Rule: rotate ownership only by deploying a fresh
contract pair and migrating funds with `withdraw`. The frontend and README state
this; the demo does not rotate owners.

### 5.3 Payee griefing

- **Refusing to confirm delivery:** funds stay escrowed; after `dueTimestamp` the
  payer can `refundAfterTimeout`. The payee cannot force a release before the
  challenge period ends, and cannot extend the lock.
- **Dispute griefing:** either side can raise a dispute, which freezes the invoice
  (`Disputed` is strictly isolated from `Funded`; `refundAfterTimeout` cannot
  interrupt a dispute). Resolution is payer-only (`resolveDispute`), which is a
  deliberate centralization for the demo: the payer is the judge. In production
  this should be an arbitrator or a multisig, not a single payer key.
- **Challenge-period edge (audit round 2, Low-2):** if an invoice is funded less
  than 3 days before `dueTimestamp`, `releaseAfterChallenge` becomes unreachable
  (challenge deadline lands after `dueTimestamp`); the payee then depends on
  `confirmDelivery`, and a timeout refunds instead. The relayer and frontend must
  warn when `dueTimestamp - now < 3 days`. The demo invoices all use a due date
  (2026-12-04) well beyond the challenge window, so this did not occur.

### 5.4 Malicious invoice input to the relayer

The relayer validates in a fixed order and trusts **only chain state**, never the
invoice JSON: format → invoice registered and `Open` → session valid → payee
whitelisted → per-tx cap → remaining cap → vault balance → not expired. A crafted
invoice can at most produce a rejection (outcomes 1–8), which is itself logged.
`payInvoice` is only sent after all nine checks pass, and only in the strict order
`payInvoice` → wait for success receipt → `logDecision`; if payment fails, no
decision is logged as approved. `simulatePay` (`eth_call`) previews reverts without
sending a transaction. The relayer never uses off-chain caches as a substitute for
chain reads.

### 5.5 Relayer / host compromise

A compromised relayer host could suppress decisions, submit false ones, or approve
invoices the chain state would reject — but the vault re-checks every condition on
chain, so a false approval reverts and costs the attacker gas, not funds. What a
compromised relayer *can* do: hide rejections (they are also logged on chain for
outcomes 0–6 and 8, so suppression is detectable by comparing the ledger with
`DecisionLogged` events) and, for outcome 7, produce off-chain-only records (by
design: `logDecision` reverts without a valid session). Detection: anyone can
recompute `decisionHash` from the ledger and compare it with the on-chain event;
the README gives the exact command. The relayer holds the agent key, so host
compromise is equivalent to agent-key compromise (§5.1) and is bounded the same way.

### 5.6 Front-running and ordering

- **Permit (EIP-2612):** `fundWithPermit` is front-run resistant by construction
  (round-1 Medium-2 fix): permit is skipped when allowance already suffices, and a
  front-run permit only sets the allowance the payer intended anyway.
- **EIP-3009 `receiveWithAuthorization`:** validates `to == address(this)` with
  nonce-based replay protection; a third party cannot consume the authorization
  on chain.
- **Challenge/refund race:** fixed in round 1 (High-1); the two windows are
  disjoint by one second at `dueTimestamp`.
- **Invoice creation front-running:** `invoiceId` is caller-chosen; an attacker who
  sees a pending `createInvoice` cannot steal the id usefully — the invoice is
  bound to its payee/amount at creation, and funding still requires the vault's
  session checks.

### 5.7 Reentrancy and token assumptions

- All fund-moving functions follow checks-effects-interactions and carry
  `nonReentrant` (`payInvoice`, `fundInvoice`, `confirmDelivery`,
  `releaseAfterChallenge`, `resolveDispute`, `refundAfterTimeout`, `fund`,
  `fundWithPermit`, `fundWithAuthorization`, `withdraw`, `rescueERC20`).
- `payInvoice` uses per-transaction `forceApprove(escrow, amount)`; residual
  allowance after the transfer is 0 (no infinite approval).
- **Assumption (audit round 2, Informational-3):** the token is non-fee-on-transfer
  and its `receiveWithAuthorization` reverts on failure. The demo token satisfies
  this; the Aevum fork tests verified it for `tUSD8`. A fee-on-transfer or
  rebasing settlement token would break vault accounting and **must** be re-audited
  before use.
- `approveEscrow` does not verify that the escrow's `vault()` points back at the
  vault; it can only be set once, so the deploy script must check the addresses.
  The deployment record (`project/DEPLOY.md` §9) does this explicitly.

### 5.8 Time dependence

Session expiry, invoice due dates, and the 3-day challenge period all read
`block.timestamp`. Validator timestamp manipulation of a few seconds is irrelevant
at these timescales (audit round 1, §2). Long-term clock drift between the
relayer's wall clock and chain time is handled by reading the latest block time
for expiry checks, not local time.

### 5.9 Testnet-only assumptions (not production claims)

- Faucet HSK and tUSDP are valueless; the demo proves mechanics, not economic
  security.
- The explorer/RPC are trusted for display purposes; every important claim in the
  demo is also verifiable from raw RPC responses (`eth_getTransactionReceipt`,
  `eth_call`), and the README lists the commands.
- No contract verification on the explorer is claimed; source + ABI + deployment
  bytecode hashes are shipped for independent verification.

## 6. HSP (not integrated — stated, not hidden)

Track 2 asks for HSP (HashKey Settlement Platform). No public HSP API documentation
exists; the only lead is emailing `hsp_hackathon@hashkey.com` to register for
`app_key` / `app_secret`. We sent that email and built the pure-on-chain enforcement
layer first. The vault is the on-chain counterpart of an HSP Payment Mandate
(policy + caps + whitelist + expiry + revocation), so a future HSP gateway adapter
would sit *in front of* the vault, not replace it. Until HSP credentials and docs
arrive, no HSP trust assumptions are made and none are claimed.

## 7. Residual risk register

| # | Risk | Severity | Status |
|---|---|---|---|
| R1 | Compromised agent key spends up to `totalCap` to a whitelisted payee | Medium | Accepted for demo; mitigate with small caps, short sessions, monitoring, instant revoke |
| R2 | Compromised owner key = full vault loss | High | Accepted for testnet (fresh test key, valueless funds); production requires multisig + timelock |
| R3 | Owner rotation desyncs `InvoiceEscrow.payer` (audit Low-1) | Low | Documented; rotate only via fresh deployment + `withdraw` migration |
| R4 | Invoice funded < 3 days before due → `releaseAfterChallenge` unreachable (audit Low-2) | Low | Frontend/relayer warning required; demo invoices avoid the window |
| R5 | Fee-on-transfer / non-standard settlement token breaks accounting (audit Info-3) | Medium | Re-audit required before any token change; mainnet must use the official token |
| R6 | `approveEscrow` does not verify escrow↔vault binding (audit Info-3) | Low | Deploy script checks addresses; record in DEPLOY.md |
| R7 | Payer is sole dispute judge (centralization) | Medium | Accepted for demo; production needs an arbitrator or multisig |
| R8 | Outcome-7 decisions are off-chain only | Low | By design (no valid session for the log call); revert evidence (`SessionIsRevoked`) is kept in the ledger |
| R9 | Relayer host compromise ≈ agent-key compromise | Medium | Bounded by §5.1; detection via on-chain `DecisionLogged` comparison |
| R10 | HSP integration not yet done | — | Not a risk to the demo; a future integration needs its own review |

## 8. Before any mainnet use

1. Replace tUSDP with the official settlement token and re-audit the contracts
   against that token's actual behavior (transfer fees, hooks, decimals).
2. Put the owner behind a multisig with a timelock; define the owner-rotation
   procedure (fresh deployment + migration).
3. Replace the single-payer dispute judge with an arbitrator or multisig.
4. Re-run the full test + smoke suites against the production token on testnet,
   then verify the deployed bytecode on the explorer.
5. Set conservative caps and short sessions; monitor `DecisionLogged` events.
6. Never reuse demo keys, demo sessions, or demo invoice ids on mainnet.
