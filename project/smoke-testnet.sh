#!/bin/bash
# HSK PolicyPay testnet smoke (chain 133). Deploys + full-flow smoke on HSK testnet.
# Deployer is the faucet-funded test keypair; all other roles are throwaway keys
# generated in-memory in this shell only. NEVER prints private keys.
export PATH="$HOME/.foundry/bin:$PATH"
RPC=https://testnet.hsk.xyz
LOG=/tmp/hsk_smoke_testnet.log
: > "$LOG"
say() { echo "$*" | tee -a "$LOG"; }

# Deployer keypair (testnet only) — read from .secrets, never printed.
PAYER_KEY=$(python3 -c "import json;print(json.load(open('/home/hatch/workspace/agent-earn/.secrets/hsk_test_keypair.json'))['private_key'])")
PAYER=0x4a29a76EC4D23E00A434451b651C18a21C54fD2D
say "payer (deployer): $PAYER"
say "payer HSK balance: $(cast balance "$PAYER" --rpc-url "$RPC") wei"

newkey() { cast wallet new --json | python3 -c "import json,sys;d=json.load(sys.stdin)['data'][0];print(d['private_key']+ ' ' +d['address'])"; }
read AGENT_KEY AGENT <<< "$(newkey)"
read PAYEE_KEY PAYEE <<< "$(newkey)"
read ATTACKER_KEY ATTACKER <<< "$(newkey)"
say "agent:    $AGENT"
say "payee:    $PAYEE"
say "attacker: $ATTACKER"

# Fund roles with testnet HSK for gas (0.02 HSK each is far more than needed at ~1 gwei).
for A in "$AGENT" "$PAYEE" "$ATTACKER"; do
  cast send "$A" --value 0.02ether --rpc-url "$RPC" --private-key "$PAYER_KEY" >/dev/null 2>&1 \
    || { say "FUND FAILED for $A"; exit 1; }
done
say "roles funded: agent=$(cast balance "$AGENT" --rpc-url "$RPC") payee=$(cast balance "$PAYEE" --rpc-url "$RPC") attacker=$(cast balance "$ATTACKER" --rpc-url "$RPC") wei"

cd ~/workspace/agent-earn/hsk/project
forge script script/DeployPolicyPay.s.sol --rpc-url hsk_testnet --broadcast --private-key "$PAYER_KEY" >/tmp/deploy_testnet.out 2>&1 \
  || { say "DEPLOY FAILED"; tail -30 /tmp/deploy_testnet.out; exit 1; }
say "deploy output:"; grep -E "token|vault|escrow|payer|chainId" /tmp/deploy_testnet.out | tee -a "$LOG"
BCAST=~/workspace/agent-earn/hsk/project/broadcast/DeployPolicyPay.s.sol/133/run-latest.json
python3 - "$BCAST" <<'EOF' >> /tmp/hsk_smoke_testnet.log
import json, sys
d = json.load(open(sys.argv[1]))
for tx in d.get("transactions", []):
    print(f"deploy {tx.get('transactionType')} {tx.get('contractName')} -> {tx.get('contractAddress')} hash={tx.get('hash')}")
EOF
TOKEN=$(python3 -c "import json;d=json.load(open('$BCAST'));print([t['contractAddress'] for t in d['transactions'] if t.get('contractName')=='MockToken'][0])")
VAULT=$(python3 -c "import json;d=json.load(open('$BCAST'));print([t['contractAddress'] for t in d['transactions'] if t.get('contractName')=='PolicyVault'][0])")
ESCROW=$(python3 -c "import json;d=json.load(open('$BCAST'));print([t['contractAddress'] for t in d['transactions'] if t.get('contractName')=='InvoiceEscrow'][0])")
say "token:  $TOKEN"
say "vault:  $VAULT"
say "escrow: $ESCROW"
say "deployer tUSDP balance: $(cast call "$TOKEN" "balanceOf(address)(uint256)" "$PAYER" --rpc-url "$RPC") (expect 1000000000000)"

NOW=$(date +%s); EXPIRY=$((NOW + 30*86400)); DUE=$((NOW + 7*86400))
TOTAL=80000000; PERTX=40000000; FUND=100000000000
INV1=$(cast keccak "hsk-testnet-invoice-1"); INV2=$(cast keccak "hsk-testnet-invoice-2")
INV2B=$(cast keccak "hsk-testnet-invoice-2b"); INV3=$(cast keccak "hsk-testnet-invoice-3")
INV4=$(cast keccak "hsk-testnet-invoice-4"); INV5=$(cast keccak "hsk-testnet-invoice-5")

tx() { # $1=desc $2=key, rest=args
  local desc="$1"; local key="$2"; shift 2
  local out rc h
  out=$(cast send "$@" --rpc-url "$RPC" --private-key "$key" 2>&1); rc=$?
  h=$(echo "$out" | grep -oP 'transactionHash\s+\K0x[0-9a-fA-F]+' | head -1)
  if [ $rc -eq 0 ]; then say "OK   $desc hash=${h:-?}"; else say "FAIL $desc rc=$rc :: $(echo "$out" | tail -2 | tr '\n' ' ')"; fi
  return $rc
}
expect_revert() { # $1=desc $2=selector $3=key, rest=args
  local desc="$1"; local sel="$2"; local key="$3"; shift 3
  local out rc
  out=$(cast send "$@" --rpc-url "$RPC" --private-key "$key" 2>&1); rc=$?
  if [ $rc -ne 0 ] && echo "$out" | grep -qi "${sel:2}"; then
    say "OK   $desc reverted as expected ($sel)"
  elif [ $rc -ne 0 ]; then
    say "??   $desc reverted but selector $sel NOT found in: $(echo "$out" | tail -3 | tr '\n' ' ')"
  else
    say "FAIL $desc did NOT revert (expected $sel)"
  fi
}
SEL_PERTX=$(cast sig "ExceedsPerTxCap()")
SEL_TOTAL=$(cast sig "ExceedsTotalCap()")
SEL_NOTPAYEE=$(cast sig "NotPayee()")
SEL_WRONGSTATE=$(cast sig "WrongState()")
SEL_REVOKED=$(cast sig "SessionIsRevoked()")
say "selectors: perTx=$SEL_PERTX total=$SEL_TOTAL notPayee=$SEL_NOTPAYEE wrongState=$SEL_WRONGSTATE revoked=$SEL_REVOKED"

tx "approve vault" "$PAYER_KEY" "$TOKEN" "approve(address,uint256)" "$VAULT" "$FUND"
tx "fund vault 100000e6" "$PAYER_KEY" "$VAULT" "fund(uint256)" "$FUND"
say "vault token balance: $(cast call "$TOKEN" "balanceOf(address)(uint256)" "$VAULT" --rpc-url "$RPC") (expect 100000000000)"
tx "createSession agent cap 80e6/40e6" "$PAYER_KEY" "$VAULT" "createSession(address,uint256,uint256,uint256,address[])" "$AGENT" "$TOTAL" "$PERTX" "$EXPIRY" "[$PAYEE]"
tx "createInvoice inv1 40e6" "$PAYER_KEY" "$ESCROW" "createInvoice(bytes32,address,uint256,uint256)" "$INV1" "$PAYEE" "$PERTX" "$DUE"
tx "payInvoice inv1 40e6 (agent)" "$AGENT_KEY" "$VAULT" "payInvoice(address,bytes32,address,uint256)" "$ESCROW" "$INV1" "$PAYEE" "$PERTX"
# Duplicate pay while total cap still has 40e6 room -> cap check passes, escrow rejects WrongState.
expect_revert "payInvoice inv1 again (duplicate, cap room left)" "$SEL_WRONGSTATE" "$AGENT_KEY" "$VAULT" "payInvoice(address,bytes32,address,uint256)" "$ESCROW" "$INV1" "$PAYEE" "$PERTX"
tx "createInvoice inv2 40e6+1" "$PAYER_KEY" "$ESCROW" "createInvoice(bytes32,address,uint256,uint256)" "$INV2" "$PAYEE" "40000001" "$DUE"
expect_revert "payInvoice inv2 40000001 (over per-tx cap)" "$SEL_PERTX" "$AGENT_KEY" "$VAULT" "payInvoice(address,bytes32,address,uint256)" "$ESCROW" "$INV2" "$PAYEE" "40000001"
tx "createInvoice inv2b 40e6" "$PAYER_KEY" "$ESCROW" "createInvoice(bytes32,address,uint256,uint256)" "$INV2B" "$PAYEE" "$PERTX" "$DUE"
tx "payInvoice inv2b 40e6 (agent, fills total cap)" "$AGENT_KEY" "$VAULT" "payInvoice(address,bytes32,address,uint256)" "$ESCROW" "$INV2B" "$PAYEE" "$PERTX"
# Duplicate pay now that total cap is full -> cap check fires first (ExceedsTotalCap).
expect_revert "payInvoice inv1 again (duplicate, cap full)" "$SEL_TOTAL" "$AGENT_KEY" "$VAULT" "payInvoice(address,bytes32,address,uint256)" "$ESCROW" "$INV1" "$PAYEE" "$PERTX"
tx "createInvoice inv3 1" "$PAYER_KEY" "$ESCROW" "createInvoice(bytes32,address,uint256,uint256)" "$INV3" "$PAYEE" "1" "$DUE"
expect_revert "payInvoice inv3 1 (over total cap)" "$SEL_TOTAL" "$AGENT_KEY" "$VAULT" "payInvoice(address,bytes32,address,uint256)" "$ESCROW" "$INV3" "$PAYEE" "1"
tx "createInvoice inv4 attacker payee" "$PAYER_KEY" "$ESCROW" "createInvoice(bytes32,address,uint256,uint256)" "$INV4" "$ATTACKER" "1000000" "$DUE"
expect_revert "payInvoice inv4 (non-whitelisted payee)" "$SEL_NOTPAYEE" "$AGENT_KEY" "$VAULT" "payInvoice(address,bytes32,address,uint256)" "$ESCROW" "$INV4" "$ATTACKER" "1000000"
tx "confirmDelivery inv1 (release to payee)" "$PAYER_KEY" "$ESCROW" "confirmDelivery(bytes32)" "$INV1"
say "payee token balance: $(cast call "$TOKEN" "balanceOf(address)(uint256)" "$PAYEE" --rpc-url "$RPC") (expect 40000000)"
tx "raiseDispute inv2b" "$PAYER_KEY" "$ESCROW" "raiseDispute(bytes32)" "$INV2B"
tx "resolveDispute inv2b refund=false (refund to vault)" "$PAYER_KEY" "$ESCROW" "resolveDispute(bytes32,bool)" "$INV2B" "false"
say "vault token balance after refund: $(cast call "$TOKEN" "balanceOf(address)(uint256)" "$VAULT" --rpc-url "$RPC") (expect 99960000000)"
tx "revokeSession" "$PAYER_KEY" "$VAULT" "revokeSession()"
tx "createInvoice inv5 1e6" "$PAYER_KEY" "$ESCROW" "createInvoice(bytes32,address,uint256,uint256)" "$INV5" "$PAYEE" "1000000" "$DUE"
expect_revert "payInvoice inv5 after revoke" "$SEL_REVOKED" "$AGENT_KEY" "$VAULT" "payInvoice(address,bytes32,address,uint256)" "$ESCROW" "$INV5" "$PAYEE" "1000000"
say "payer HSK balance end: $(cast balance "$PAYER" --rpc-url "$RPC") wei"
say "SMOKE DONE"
