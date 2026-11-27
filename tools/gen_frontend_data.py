#!/usr/bin/env python3
"""Validate the PolicyPay demo ledgers and generate frontend/data.js.

--verify-rpc verifies the verified-facts.json snapshot at the maximum demo
transaction block by default. With --verify-latest it checks current chain state
instead; later demos can drift balances and session state, so snapshot mismatches
are expected in that mode.
"""

import argparse
import copy
import http.client
import json
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from decimal import Decimal, localcontext
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VERIFIED_FACTS = ROOT / "frontend" / "verified-facts.json"
DEMO_RUN = ROOT / "agent" / "ledger" / "demo-run-2026-11-27.json"
DECISIONS = ROOT / "agent" / "ledger" / "decisions.json"
OUTPUT = ROOT / "frontend" / "data.js"
SOURCE_NAMES = (
    "frontend/verified-facts.json",
    "agent/ledger/demo-run-2026-11-27.json",
    "agent/ledger/decisions.json",
)

EXPECTED_CHAIN_ID = 133
EXPECTED_SNAPSHOT_BLOCK = 36268082
EXPECTED_RPC_URL = "https://testnet.hsk.xyz"
EXPECTED_EXPLORER_URL = "https://testnet-explorer.hskchain.net"
EXPECTED_FAUCET_URL = "https://faucet.hskchain.net/faucet"
EXPECTED_CONTRACTS = {
    "token": "0x87F0eBf4FC10AD8e69726900c97032456104751B",
    "vault": "0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D",
    "escrow": "0x8B1b6B427d4164e6e206022878ac5bA27B289C11",
}
EXPECTED_ESCROW_STATUS_NAMES = [
    "Open",
    "Funded",
    "Released",
    "Refunded",
    "Disputed",
    "Cancelled",
]
EXPECTED_OUTCOME_NAMES = {
    0: "APPROVED",
    1: "REJECTED_EXCEEDS_PER_TX_CAP",
    2: "REJECTED_EXCEEDS_TOTAL_CAP",
    3: "REJECTED_NOT_PAYEE",
    4: "REJECTED_DUPLICATE",
    5: "REJECTED_EXPIRED",
    6: "REJECTED_INSUFFICIENT_VAULT_BALANCE",
    7: "REJECTED_SESSION_INVALID",
    8: "REJECTED_INVOICE_NOT_FOUND",
}
EXPECTED_TRANSACTION_ACTIONS = frozenset(
    {
        "createSession",
        "createInvoice",
        "payInvoice",
        "logDecision",
        "confirmDelivery",
        "raiseDispute",
        "resolveDispute",
        "revokeSession",
    }
)
RECEIPT_REQUIREMENTS = {
    "createSession": ("vault", "SessionCreated(address,uint256,uint256,uint256)"),
    "createInvoice": ("escrow", "InvoiceCreated(bytes32,address,uint256,uint256)"),
    "payInvoice": ("vault", "InvoicePaid(bytes32,address,uint256,uint256)"),
    "logDecision": ("vault", "DecisionLogged(bytes32,bytes32,uint8,address,uint256)"),
    "confirmDelivery": ("escrow", "InvoiceReleased(bytes32,address,uint256)"),
    "raiseDispute": ("escrow", "InvoiceDisputed(bytes32)"),
    "resolveDispute": ("escrow", "DisputeResolved(bytes32,bool)"),
    "revokeSession": ("vault", "SessionRevoked(address)"),
}
DECISION_HASH_FIELDS = (
    "invoiceId",
    "payee",
    "amount",
    "dueTimestamp",
    "outcome",
    "reason",
    "checks",
)
HASH_RE = re.compile(r"^0x[0-9a-f]{64}$")
ADDRESS_RE = re.compile(r"^0x[0-9a-fA-F]{40}$")
DECIMAL_RE = re.compile(r"^[0-9]+$")
DECIMAL_HSK_RE = re.compile(r"^[0-9]+\.[0-9]+$")
DECIMAL_HSK_AMOUNT_RE = re.compile(r"^[0-9]+(?:\.[0-9]+)?$")
HKT_RE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}$")
HKT_SECONDS_RE = re.compile(
    r"^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}$"
)
RPC_QUANTITY_RE = re.compile(r"^0x[0-9a-fA-F]+$")
RPC_DATA_RE = re.compile(r"^0x[0-9a-fA-F]*$")
HASH_KEYS = frozenset(
    {
        "hash",
        "decisionHash",
        "invoiceId",
        "tx",
        "createSessionTx",
        "revokeSessionTx",
        "deployTx",
        "approveEscrow",
        "mint",
    }
)
ADDRESS_KEYS = frozenset(
    {"address", "agentSigner", "payee", "payees", "agent", "attacker", "payer"}
)
CHECK_NAMES = (
    "validFormat",
    "invoiceRegistered",
    "invoiceOpen",
    "sessionValid",
    "payeeAllowed",
    "withinPerTxCap",
    "withinRemainingCap",
    "vaultHasBalance",
    "invoiceNotExpired",
)
SCENARIO_TITLES = {
    "S1": "Escrow payment and release",
    "S2": "Rejected: exceeds the per-transaction cap",
    "S3": "Rejected: payee is not whitelisted",
    "S4": "Rejected: duplicate submission",
    "S5": "Dispute and refund",
    "S6": "Revocation blocks the next payment",
}
VERIFICATION_AMOUNT_FIELDS = (
    "payeeBalanceBefore",
    "payeeBalanceAfter",
    "payeeBalanceIncrease",
    "vaultBalanceBefore",
    "vaultBalanceAfterFunding",
    "vaultBalanceAfterRefund",
    "vaultBalanceRecovery",
)
KECCAK_MASK = (1 << 64) - 1
KECCAK_ROUND_CONSTANTS = (
    0x0000000000000001,
    0x0000000000008082,
    0x800000000000808A,
    0x8000000080008000,
    0x000000000000808B,
    0x0000000080000001,
    0x8000000080008081,
    0x8000000000008009,
    0x000000000000008A,
    0x0000000000000088,
    0x0000000080008009,
    0x000000008000000A,
    0x000000008000808B,
    0x800000000000008B,
    0x8000000000008089,
    0x8000000000008003,
    0x8000000000008002,
    0x8000000000000080,
    0x000000000000800A,
    0x800000008000000A,
    0x8000000080008081,
    0x8000000000008080,
    0x0000000080000001,
    0x8000000080008008,
)
KECCAK_ROTATION_OFFSETS = (
    0,
    1,
    62,
    28,
    27,
    36,
    44,
    6,
    55,
    20,
    3,
    10,
    43,
    25,
    39,
    41,
    45,
    15,
    21,
    8,
    18,
    2,
    61,
    56,
    14,
)


class DataError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise DataError(message)


def require_fields(value, fields, context):
    require(isinstance(value, dict), f"{context} must be an object")
    for field in fields:
        require(field in value and value[field] is not None, f"Missing {context}.{field}")


def rotate_left_64(value, shift):
    if shift == 0:
        return value
    return ((value << shift) | (value >> (64 - shift))) & KECCAK_MASK


def keccak_f1600(state):
    for round_constant in KECCAK_ROUND_CONSTANTS:
        columns = [
            state[x]
            ^ state[x + 5]
            ^ state[x + 10]
            ^ state[x + 15]
            ^ state[x + 20]
            for x in range(5)
        ]
        deltas = [
            columns[(x - 1) % 5] ^ rotate_left_64(columns[(x + 1) % 5], 1)
            for x in range(5)
        ]
        for y in range(5):
            for x in range(5):
                state[x + 5 * y] ^= deltas[x]
        rotated = [0] * 25
        for y in range(5):
            for x in range(5):
                rotated[y + 5 * ((2 * x + 3 * y) % 5)] = rotate_left_64(
                    state[x + 5 * y], KECCAK_ROTATION_OFFSETS[x + 5 * y]
                )
        for y in range(5):
            for x in range(5):
                state[x + 5 * y] = (
                    rotated[x + 5 * y]
                    ^ (
                        (~rotated[(x + 1) % 5 + 5 * y])
                        & rotated[(x + 2) % 5 + 5 * y]
                    )
                ) & KECCAK_MASK
        state[0] ^= round_constant


def keccak256(data):
    data = bytes(data)
    rate = 136
    padded = bytearray(data)
    padded.extend(b"\x00" * (rate - len(padded) % rate))
    padded[len(data)] ^= 0x01
    padded[-1] ^= 0x80
    state = [0] * 25
    for offset in range(0, len(padded), rate):
        block = padded[offset : offset + rate]
        for lane in range(rate // 8):
            state[lane] ^= int.from_bytes(block[lane * 8 : (lane + 1) * 8], "little")
        keccak_f1600(state)
    return b"".join(lane.to_bytes(8, "little") for lane in state[:4])


def self_test_keccak():
    vectors = (
        (b"", "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"),
        (b"abc", "4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45"),
    )
    for payload, expected in vectors:
        actual = keccak256(payload).hex()
        require(actual == expected, f"Keccak-256 self-test failed for {payload!r}: {actual}")


def canonical_decision_json(decision):
    require_fields(decision, DECISION_HASH_FIELDS, "decision")
    payload = {field: decision[field] for field in DECISION_HASH_FIELDS}
    return json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )


def compute_decision_hash(decision):
    canonical = canonical_decision_json(decision).encode("utf-8")
    return "0x" + keccak256(canonical).hex()


def validate_eip55(address, context):
    require(
        isinstance(address, str) and ADDRESS_RE.fullmatch(address),
        f"Invalid or missing address at {context}",
    )
    hexadecimal = address[2:]
    digest = keccak256(hexadecimal.lower().encode("ascii")).hex()
    checksummed = "".join(
        character.upper() if character in "abcdef" and int(digest[index], 16) >= 8 else character
        for index, character in enumerate(hexadecimal.lower())
    )
    require(hexadecimal == checksummed, f"Invalid EIP-55 checksum at {context}")


def load_json(path):
    try:
        with path.open("r", encoding="utf-8") as handle:
            return json.load(handle)
    except json.JSONDecodeError as exc:
        raise DataError(f"Invalid JSON in {path.relative_to(ROOT)}: {exc}") from exc


def validate_tree(value, path, key=None):
    if isinstance(value, dict):
        for child_key, child_value in value.items():
            validate_tree(child_value, f"{path}.{child_key}", child_key)
        return
    if isinstance(value, list):
        for index, child_value in enumerate(value):
            validate_tree(child_value, f"{path}[{index}]", key)
        return
    if key in HASH_KEYS:
        require(
            isinstance(value, str) and HASH_RE.fullmatch(value),
            f"Invalid or missing 32-byte hash at {path}",
        )
    if key in ADDRESS_KEYS:
        validate_eip55(value, path)


def validate_amount(value, context):
    require(
        isinstance(value, str) and DECIMAL_RE.fullmatch(value),
        f"{context} must be a decimal base-unit string",
    )


def validate_iso_timestamp(value, context):
    require(isinstance(value, str) and value, f"{context} must be an ISO timestamp string")
    normalized = value[:-1] + "+00:00" if value.endswith("Z") else value
    try:
        datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise DataError(f"{context} must be a valid ISO timestamp") from exc


def validate_hkt(value, context, allow_seconds=False):
    require(isinstance(value, str), f"{context} must be a string")
    if allow_seconds:
        require(
            HKT_RE.fullmatch(value) or HKT_SECONDS_RE.fullmatch(value),
            f"{context} has an invalid HKT timestamp format",
        )
        format_string = "%Y-%m-%d %H:%M:%S" if len(value) == 19 else "%Y-%m-%d %H:%M"
    else:
        require(HKT_RE.fullmatch(value), f"{context} has an invalid HKT timestamp format")
        format_string = "%Y-%m-%d %H:%M"
    try:
        datetime.strptime(value, format_string)
    except ValueError as exc:
        raise DataError(f"{context} has an invalid HKT timestamp") from exc


def validate_simulation(simulation, context):
    require(isinstance(simulation, dict), f"{context} must be an object")
    require("success" in simulation, f"Missing {context}.success")
    require("revertReason" in simulation, f"Missing {context}.revertReason")
    require(type(simulation["success"]) is bool, f"{context}.success must be boolean")
    require(
        simulation["revertReason"] is None or isinstance(simulation["revertReason"], str),
        f"{context}.revertReason must be a string or null",
    )


def validate_hsk_balance(value, wei, context):
    require(
        isinstance(value, str) and DECIMAL_HSK_RE.fullmatch(value),
        f"{context} must be a decimal fractional string",
    )
    validate_amount(wei, f"{context}Wei")
    with localcontext() as context_decimal:
        context_decimal.prec = max(50, len(value) + len(wei) + 25)
        converted = Decimal(value) * Decimal(10**18)
        expected = Decimal(wei)
    require(converted == expected, f"{context} does not exactly match {context}Wei")


def format_tusdp(value, context):
    validate_amount(value, context)
    whole, fraction = divmod(int(value), 1_000_000)
    if fraction == 0:
        return f"{whole}.00 tUSDP"
    digits = f"{fraction:06d}".rstrip("0").ljust(2, "0")
    return f"{whole}.{digits} tUSDP"


def format_hkt(timestamp, context):
    require(
        isinstance(timestamp, (int, str)) and DECIMAL_RE.fullmatch(str(timestamp)),
        f"{context} must be a Unix timestamp",
    )
    hkt = timezone(timedelta(hours=8))
    value = datetime.fromtimestamp(int(timestamp), timezone.utc).astimezone(hkt)
    return value.strftime("%Y-%m-%d %H:%M:%S HKT")


def format_hkt_minutes(timestamp, context):
    require(
        isinstance(timestamp, (int, str)) and DECIMAL_RE.fullmatch(str(timestamp)),
        f"{context} must be a Unix timestamp",
    )
    hkt = timezone(timedelta(hours=8))
    value = datetime.fromtimestamp(int(timestamp), timezone.utc).astimezone(hkt)
    return value.strftime("%Y-%m-%d %H:%M")


def canonical_action(action):
    if not isinstance(action, str):
        return ""
    canonical = re.sub(r"^S\d+ ", "", action)
    if re.fullmatch(r"resolveDispute\([^)]*\)", canonical):
        return "resolveDispute"
    return canonical


def validate_transaction(tx, context, explorer):
    require_fields(
        tx, ("action", "hash", "explorerUrl", "status", "blockNumber"), context
    )
    require(isinstance(tx["action"], str) and tx["action"].strip(), f"{context}.action must be non-empty")
    require(
        canonical_action(tx["action"]) in EXPECTED_TRANSACTION_ACTIONS,
        f"{context}.action is not a recognized demo action",
    )
    require(tx["status"] == "success", f"{context} has non-success status")
    require(
        DECIMAL_RE.fullmatch(str(tx["blockNumber"])),
        f"{context}.blockNumber must be a decimal integer",
    )
    expected_url = f"{explorer}/tx/{tx['hash']}"
    require(
        tx["explorerUrl"] == expected_url,
        f"{context}.explorerUrl does not match its hash and the verified explorer",
    )


def decision_key(decision):
    require_fields(decision, ("invoiceId", "outcome", "decisionHash"), "decision")
    return (decision["invoiceId"], decision["outcome"], decision["decisionHash"])


def enrich_decision(decision, context):
    require_fields(
        decision,
        (
            "invoiceId",
            "payee",
            "amount",
            "dueTimestamp",
            "outcome",
            "reason",
            "checks",
            "decisionHash",
            "decidedAt",
        ),
        context,
    )
    require(type(decision["outcome"]) is int and 0 <= decision["outcome"] <= 8, f"{context}.outcome must be an integer from 0 to 8")
    require(type(decision["dueTimestamp"]) is int and decision["dueTimestamp"] > 0, f"{context}.dueTimestamp must be a positive integer")
    require(isinstance(decision["reason"], str) and decision["reason"], f"Missing {context}.reason")
    require(isinstance(decision["checks"], dict), f"{context}.checks must be an object")
    require(set(decision["checks"].keys()) == set(CHECK_NAMES), f"{context} must contain the 9 expected checks")
    for name, passed in decision["checks"].items():
        require(type(passed) is bool, f"{context}.checks.{name} must be boolean")
    validate_iso_timestamp(decision["decidedAt"], f"{context}.decidedAt")
    if "simulation" in decision:
        validate_simulation(decision["simulation"], f"{context}.simulation")
    expected_hash = compute_decision_hash(decision)
    require(
        decision["decisionHash"] == expected_hash,
        f"{context}.decisionHash does not match the canonical decision payload",
    )
    enriched = copy.deepcopy(decision)
    enriched["amountHuman"] = format_tusdp(decision["amount"], f"{context}.amount")
    return enriched


def enrich_verification(verification, decision, context):
    require(isinstance(verification, dict), f"{context} must be an object")
    enriched = copy.deepcopy(verification)
    for field in VERIFICATION_AMOUNT_FIELDS:
        if field in verification:
            enriched[f"{field}Human"] = format_tusdp(
                verification[field], f"{context}.{field}"
            )
    payee_fields = ("payeeBalanceBefore", "payeeBalanceAfter", "payeeBalanceIncrease")
    if all(field in verification for field in payee_fields):
        require(
            int(verification["payeeBalanceAfter"])
            - int(verification["payeeBalanceBefore"])
            == int(verification["payeeBalanceIncrease"]),
            f"{context} payee balance arithmetic does not match",
        )
    refund_fields = (
        "vaultBalanceAfterFunding",
        "vaultBalanceAfterRefund",
        "vaultBalanceRecovery",
    )
    if all(field in verification for field in refund_fields):
        require(
            int(verification["vaultBalanceAfterRefund"])
            - int(verification["vaultBalanceAfterFunding"])
            == int(verification["vaultBalanceRecovery"]),
            f"{context} vault refund arithmetic does not match",
        )
    if "vaultBalanceBefore" in verification and "vaultBalanceAfterFunding" in verification:
        require(
            int(verification["vaultBalanceBefore"])
            - int(verification["vaultBalanceAfterFunding"])
            == int(decision["amount"]),
            f"{context} vault funding delta does not match the decision amount",
        )
    return enriched


def build_data(facts, demo, decision_records):
    require(isinstance(facts, dict), "verified-facts.json must contain an object")
    require(isinstance(demo, dict), "demo run must contain an object")
    require(isinstance(decision_records, list), "decisions.json must contain an array")
    require(
        snapshot_block_number(demo) == EXPECTED_SNAPSHOT_BLOCK,
        "Demo snapshot block does not match the frozen block 36268082",
    )

    validate_tree(facts, "verified-facts.json")
    validate_tree(demo, "demo-run-2026-11-27.json")
    validate_tree(decision_records, "decisions.json")

    require_fields(facts, ("chain", "contracts", "faucet", "roles", "session", "finalBalances", "invoices", "meta", "outcomeNames", "escrowStatusNames"), "verified-facts.json")
    require_fields(facts["chain"], ("chainId", "name", "rpc", "explorer"), "chain")
    require(type(facts["chain"]["chainId"]) is int and facts["chain"]["chainId"] == EXPECTED_CHAIN_ID, "chain.chainId must be integer 133")
    require(type(demo.get("chainId")) is int and demo["chainId"] == EXPECTED_CHAIN_ID, "Demo chainId must be integer 133")
    require(demo["chainId"] == facts["chain"]["chainId"], "Demo and verified-facts chain IDs differ")
    require(demo.get("status") == "completed", "Demo run is not completed")
    require(facts["chain"]["explorer"] == EXPECTED_EXPLORER_URL, "chain.explorer does not match the frozen HSK testnet explorer")
    require(facts["chain"]["rpc"] == EXPECTED_RPC_URL, "chain.rpc does not match the frozen HSK testnet RPC")

    require(isinstance(facts["contracts"], dict), "contracts must be an object")
    for contract_name in ("token", "vault", "escrow"):
        require_fields(
            facts["contracts"].get(contract_name),
            ("name", "address", "deployTx", "deployGas"),
            f"contracts.{contract_name}",
        )
        require(
            facts["contracts"][contract_name]["address"] == EXPECTED_CONTRACTS[contract_name],
            f"contracts.{contract_name}.address does not match the frozen deployment",
        )
        require(
            type(facts["contracts"][contract_name]["deployGas"]) is int,
            f"contracts.{contract_name}.deployGas must be an integer",
        )

    require(facts["escrowStatusNames"] == EXPECTED_ESCROW_STATUS_NAMES, "escrowStatusNames do not match the contract enum")
    require(isinstance(facts["outcomeNames"], dict), "outcomeNames must be an object")
    expected_outcome_names = {str(key): value for key, value in EXPECTED_OUTCOME_NAMES.items()}
    require(facts["outcomeNames"] == expected_outcome_names, "outcomeNames do not match the relayer enum")

    require_fields(facts["faucet"], ("url", "tx", "amountHSK", "block"), "faucet")
    require(facts["faucet"]["url"] == EXPECTED_FAUCET_URL, "faucet.url does not match the frozen HSK faucet")
    require(isinstance(facts["faucet"]["amountHSK"], str) and DECIMAL_HSK_AMOUNT_RE.fullmatch(facts["faucet"]["amountHSK"]), "faucet.amountHSK must be a decimal string")
    require(type(facts["faucet"]["block"]) is int, "faucet.block must be an integer")

    require_fields(facts["roles"], ("payer", "agent", "payee", "attacker"), "roles")
    require_fields(facts["meta"], ("demoFinishedAtHKT", "demoFinishedAtUTC", "snapshotAtHKT", "note"), "meta")
    validate_hkt(facts["meta"]["demoFinishedAtHKT"], "meta.demoFinishedAtHKT", allow_seconds=True)
    validate_iso_timestamp(facts["meta"]["demoFinishedAtUTC"], "meta.demoFinishedAtUTC")
    demo_finished_at_iso = facts["meta"]["demoFinishedAtUTC"]
    demo_finished_at_normalized = (
        demo_finished_at_iso[:-1] + "+00:00"
        if demo_finished_at_iso.endswith("Z")
        else demo_finished_at_iso
    )
    demo_finished_at_utc = datetime.fromisoformat(demo_finished_at_normalized)
    require(
        demo_finished_at_utc.tzinfo is not None and demo_finished_at_utc.utcoffset() == timedelta(0),
        "meta.demoFinishedAtUTC must be a UTC ISO timestamp",
    )
    expected_demo_finished_hkt = demo_finished_at_utc.astimezone(
        timezone(timedelta(hours=8))
    ).strftime("%Y-%m-%d %H:%M:%S")
    require(
        facts["meta"]["demoFinishedAtHKT"] == expected_demo_finished_hkt,
        "meta.demoFinishedAtHKT does not match meta.demoFinishedAtUTC in UTC+8",
    )
    validate_hkt(facts["meta"]["snapshotAtHKT"], "meta.snapshotAtHKT")
    require(isinstance(facts["meta"]["note"], str), "meta.note must be a string")
    require(isinstance(facts["invoices"], dict), "invoices must be an object")

    scenarios = demo.get("scenarios")
    setup_transactions = demo.get("setupTransactions")
    require(isinstance(scenarios, list) and len(scenarios) == 6, "Demo run must contain exactly 6 scenarios")
    require(isinstance(setup_transactions, list) and len(setup_transactions) == 1, "Demo run must contain one createSession setup transaction")
    require(set(scenario.get("id") for scenario in scenarios) == set(SCENARIO_TITLES), "Scenario IDs do not match S1-S6")
    scenario_by_id = {scenario["id"]: scenario for scenario in scenarios}

    all_demo_transactions = list(setup_transactions)
    for scenario in scenarios:
        require_fields(scenario, ("id", "title", "invoiceId", "expectedOutcome", "transactions", "decision", "verification"), f"scenario {scenario.get('id')}")
        require(isinstance(scenario["transactions"], list), f"Scenario {scenario['id']} transactions must be an array")
        all_demo_transactions.extend(scenario["transactions"])

    require(len(all_demo_transactions) == 17, f"Expected exactly 17 demo transactions, found {len(all_demo_transactions)}")
    for index, tx in enumerate(all_demo_transactions):
        validate_transaction(tx, f"demo transaction[{index}]", facts["chain"]["explorer"])
    require(len({tx["hash"] for tx in all_demo_transactions}) == 17, "Demo transaction hashes must be unique")
    require(setup_transactions[0]["action"] == "createSession", "Setup transaction must be createSession")

    session_facts = facts["session"]
    require_fields(
        session_facts,
        (
            "agentSigner",
            "totalCap",
            "perTxCap",
            "expiry",
            "expiryHKT",
            "payees",
            "createSessionTx",
            "createSessionBlock",
            "revokeSessionTx",
            "remainingCapOnChain",
            "spent",
            "revoked",
            "active",
        ),
        "session",
    )
    for field in ("totalCap", "perTxCap", "spent", "remainingCapOnChain"):
        validate_amount(session_facts[field], f"session.{field}")
    require(isinstance(session_facts["payees"], list), "session.payees must be an array")
    validate_hkt(session_facts["expiryHKT"], "session.expiryHKT")
    require(
        session_facts["expiryHKT"] == format_hkt_minutes(session_facts["expiry"], "session.expiry"),
        "session.expiryHKT does not match session.expiry in UTC+8",
    )
    require(type(session_facts["revoked"]) is bool, "session.revoked must be boolean")
    require(type(session_facts["active"]) is bool, "session.active must be boolean")
    require(not session_facts["revoked"] or not session_facts["active"], "A revoked session cannot be active")
    require(session_facts["agentSigner"] == facts["roles"]["agent"], "session.agentSigner differs from roles.agent")

    total_cap = int(session_facts["totalCap"])
    spent = int(session_facts["spent"])
    require(int(session_facts["perTxCap"]) <= total_cap, "session.perTxCap exceeds totalCap")

    require_fields(demo.get("session"), ("agentSigner", "totalCap", "perTxCap", "expiry", "payees"), "demo.session")
    for field in ("agentSigner", "totalCap", "perTxCap", "payees"):
        require(demo["session"][field] == session_facts[field], f"Demo and snapshot session {field} differ")
    require(str(demo["session"]["expiry"]) == str(session_facts["expiry"]), "Demo and snapshot session expiry differ")
    require(setup_transactions[0]["hash"] == session_facts["createSessionTx"], "createSession hash differs between sources")
    require(str(setup_transactions[0]["blockNumber"]) == str(session_facts["createSessionBlock"]), "createSession block differs between sources")

    revoke_transactions = [
        tx
        for tx in all_demo_transactions
        if canonical_action(tx["action"]) == "revokeSession"
    ]
    expected_revoke_count = 1 if session_facts["revoked"] else 0
    require(len(revoke_transactions) == expected_revoke_count, "session.revoked must be true exactly when one revokeSession transaction exists")
    if revoke_transactions:
        require(revoke_transactions[0]["hash"] == session_facts["revokeSessionTx"], "revokeSession hash differs between sources")

    arithmetic_remaining = total_cap - spent
    require(arithmetic_remaining >= 0, "Session spent exceeds totalCap")
    expected_remaining = "0" if session_facts["revoked"] or not session_facts["active"] else str(arithmetic_remaining)
    require(session_facts["remainingCapOnChain"] == expected_remaining, "session.remainingCapOnChain does not match session state and arithmetic remaining")
    session_output = copy.deepcopy(session_facts)
    session_output["arithmeticRemaining"] = str(arithmetic_remaining)
    for field in ("totalCap", "perTxCap", "spent", "remainingCapOnChain", "arithmeticRemaining"):
        session_output[f"{field}Human"] = format_tusdp(session_output[field], f"session.{field}")
    session_output["createSessionTransaction"] = copy.deepcopy(setup_transactions[0])
    session_output["revokeSessionTransaction"] = copy.deepcopy(revoke_transactions[0]) if revoke_transactions else None

    scenario_by_decision = {}
    scenario_outputs = []
    approved_spent = 0
    for scenario in scenarios:
        decision = enrich_decision(scenario["decision"], f"scenario {scenario['id']} decision")
        if "simulation" in scenario:
            validate_simulation(scenario["simulation"], f"scenario {scenario['id']}.simulation")
        if scenario["id"] == "S6":
            require("simulation" in scenario, "Missing scenario S6.simulation")
            require("simulation" in scenario["decision"], "Missing scenario S6 decision.simulation")
            for simulation, context in (
                (scenario["simulation"], "scenario S6.simulation"),
                (scenario["decision"]["simulation"], "scenario S6 decision.simulation"),
            ):
                require(simulation["success"] is False, f"{context}.success must be false")
                require(isinstance(simulation["revertReason"], str) and "SessionIsRevoked" in simulation["revertReason"], f"{context}.revertReason must mention SessionIsRevoked")
        if decision["outcome"] == 0:
            approved_spent += int(decision["amount"])
        key = decision_key(decision)
        require(key not in scenario_by_decision, f"Duplicate demo decision key in scenario {scenario['id']}")
        require(scenario["invoiceId"] == decision["invoiceId"], f"Scenario {scenario['id']} invoiceId differs from its decision")
        require(scenario["expectedOutcome"] == decision["outcome"], f"Scenario {scenario['id']} expectedOutcome differs from its decision")
        require(scenario.get("outcome") == decision["outcome"], f"Scenario {scenario['id']} outcome differs from its decision")
        matching_invoices = [
            invoice
            for invoice in facts["invoices"].values()
            if invoice["invoiceId"] == scenario["invoiceId"]
        ]
        require(
            len(matching_invoices) == 1,
            f"Scenario {scenario['id']} invoice must appear exactly once in final states",
        )
        fact_invoice = matching_invoices[0]
        require_fields(
            fact_invoice,
            ("invoiceId", "payee", "amount", "dueTimestamp"),
            f"scenario {scenario['id']} invoice",
        )
        require(
            fact_invoice["payee"].lower() == decision["payee"].lower(),
            f"Scenario {scenario['id']} decision payee differs from facts.invoices",
        )
        require(
            int(fact_invoice["amount"]) == int(decision["amount"]),
            f"Scenario {scenario['id']} decision amount differs from facts.invoices",
        )
        require(
            int(fact_invoice["dueTimestamp"]) == int(decision["dueTimestamp"]),
            f"Scenario {scenario['id']} decision dueTimestamp differs from facts.invoices",
        )
        scenario_by_decision[key] = scenario
        output = copy.deepcopy(scenario)
        output["titleEn"] = SCENARIO_TITLES[scenario["id"]]
        output["decision"] = decision
        output["verification"] = enrich_verification(
            scenario["verification"],
            scenario["decision"],
            f"scenario {scenario['id']} verification",
        )
        scenario_outputs.append(output)
    require(approved_spent == spent, "session.spent does not equal the sum of approved decision amounts")

    require(len(decision_records) == 6, f"Expected exactly 6 decision records, found {len(decision_records)}")
    record_keys = set()
    decision_outputs = []
    for index, record in enumerate(decision_records):
        context = f"decisions.json[{index}]"
        require_fields(record, ("recordedAt", "decision", "txs"), context)
        validate_iso_timestamp(record["recordedAt"], f"{context}.recordedAt")
        decision = enrich_decision(record["decision"], f"{context}.decision")
        key = decision_key(decision)
        require(key not in record_keys, f"Duplicate decision key at {context}")
        record_keys.add(key)
        require(key in scenario_by_decision, f"{context} has no demo decision matching invoiceId+outcome+decisionHash")
        matching_scenario = scenario_by_decision[key]
        require(record["decision"] == matching_scenario["decision"], f"{context}.decision is not deeply equal to its demo scenario decision")
        require(isinstance(record["txs"], list), f"{context}.txs must be an array")
        serialized_txs = set()
        for tx_index, tx in enumerate(record["txs"]):
            validate_transaction(tx, f"{context}.txs[{tx_index}]", facts["chain"]["explorer"])
            serialized = json.dumps(tx, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
            require(serialized not in serialized_txs, f"{context}.txs contains a duplicate element")
            serialized_txs.add(serialized)
            require(any(tx == candidate for candidate in matching_scenario["transactions"]), f"{context}.txs[{tx_index}] is absent from its demo scenario")
        actions = [canonical_action(tx["action"]) for tx in record["txs"]]
        outcome = decision["outcome"]
        if outcome == 0:
            require(len(actions) == 2 and actions.count("payInvoice") == 1 and actions.count("logDecision") == 1, f"{context}.txs must contain exactly one payInvoice and one logDecision")
        elif outcome == 7:
            require(not actions, f"{context}.txs must be empty for outcome 7")
        else:
            require(actions == ["logDecision"], f"{context}.txs must contain exactly one logDecision for outcome {outcome}")
        output = copy.deepcopy(record)
        output["decision"] = decision
        decision_outputs.append(output)
    require(record_keys == set(scenario_by_decision), "Decision records and demo decisions do not match")

    status_names = facts["escrowStatusNames"]
    invoice_outputs = {}
    for label, invoice in facts["invoices"].items():
        context = f"invoices.{label}"
        require_fields(invoice, ("invoiceId", "payee", "amount", "dueTimestamp", "dueHKT", "fundedAt", "challengeDeadline", "status", "statusName"), context)
        require(type(invoice["dueTimestamp"]) is int and invoice["dueTimestamp"] > 0, f"{context}.dueTimestamp must be a positive integer")
        validate_hkt(invoice["dueHKT"], f"{context}.dueHKT")
        require(
            invoice["dueHKT"] == format_hkt_minutes(invoice["dueTimestamp"], f"{context}.dueTimestamp"),
            f"{context}.dueHKT does not match dueTimestamp in UTC+8",
        )
        require(type(invoice["status"]) is int and 0 <= invoice["status"] < len(status_names), f"{context}.status is outside the escrow enum")
        require(invoice["statusName"] == status_names[invoice["status"]], f"{context} status and statusName differ")
        for field in ("fundedAt", "challengeDeadline"):
            require(type(invoice[field]) is int and invoice[field] >= 0, f"{context}.{field} must be a non-negative integer")
        output = copy.deepcopy(invoice)
        output["amountHuman"] = format_tusdp(invoice["amount"], f"{context}.amount")
        for field in ("fundedAt", "challengeDeadline"):
            if int(invoice[field]) != 0:
                output[f"{field}HKT"] = format_hkt(invoice[field], f"{context}.{field}")
        invoice_outputs[label] = output

    require_fields(
        facts["finalBalances"],
        ("payeeReceivedTotal", "payeeTUSDP", "vaultTUSDP", "agentHSK", "agentHSKWei", "deployerHSK", "deployerHSKWei"),
        "finalBalances",
    )
    balances = copy.deepcopy(facts["finalBalances"])
    for field in ("payeeReceivedTotal", "payeeTUSDP", "vaultTUSDP"):
        balances[f"{field}Human"] = format_tusdp(balances[field], f"finalBalances.{field}")
    validate_hsk_balance(balances["agentHSK"], balances["agentHSKWei"], "finalBalances.agentHSK")
    validate_hsk_balance(balances["deployerHSK"], balances["deployerHSKWei"], "finalBalances.deployerHSK")
    released_total = sum(
        int(invoice["amount"])
        for invoice in facts["invoices"].values()
        if invoice["status"] == 2
    )
    require(int(balances["payeeReceivedTotal"]) == released_total, "finalBalances.payeeReceivedTotal does not equal Released invoice amounts")
    require_fields(scenario_by_id["S5"]["verification"], ("vaultBalanceAfterRefund",), "scenario S5 verification")
    require_fields(scenario_by_id["S1"]["verification"], ("payeeBalanceAfter",), "scenario S1 verification")
    require(balances["vaultTUSDP"] == scenario_by_id["S5"]["verification"]["vaultBalanceAfterRefund"], "finalBalances.vaultTUSDP differs from S5 vaultBalanceAfterRefund")
    require(balances["payeeTUSDP"] == scenario_by_id["S1"]["verification"]["payeeBalanceAfter"], "finalBalances.payeeTUSDP differs from S1 payeeBalanceAfter")

    return {
        "chain": copy.deepcopy(facts["chain"]),
        "contracts": copy.deepcopy(facts["contracts"]),
        "faucet": copy.deepcopy(facts["faucet"]),
        "roles": copy.deepcopy(facts["roles"]),
        "session": session_output,
        "finalBalances": balances,
        "scenarios": scenario_outputs,
        "decisions": decision_outputs,
        "invoices": invoice_outputs,
        "outcomeNames": copy.deepcopy(facts["outcomeNames"]),
        "escrowStatusNames": copy.deepcopy(facts["escrowStatusNames"]),
        "meta": copy.deepcopy(facts["meta"]),
    }


def rpc_quantity(value, context):
    require(isinstance(value, str) and RPC_QUANTITY_RE.fullmatch(value), f"RPC {context} returned an invalid quantity")
    return int(value, 16)


_RPC_LAST_CALL = 0.0
_RPC_BACKOFF_SECONDS = (0.5, 2.0, 6.0, 12.0)


def rpc_request(method, params, context):
    global _RPC_LAST_CALL
    body = json.dumps(
        {"jsonrpc": "2.0", "id": 1, "method": method, "params": params},
        separators=(",", ":"),
    ).encode("utf-8")
    request = urllib.request.Request(
        EXPECTED_RPC_URL,
        data=body,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "PolicyPay-HSK-verify/1.0",
            "Connection": "close",
        },
        method="POST",
    )
    # Cloudflare 边缘偶发 403 / 截断 chunked 响应：限速 + 重试 + curl 兜底。
    response_body = None
    last_error = None
    for attempt in range(len(_RPC_BACKOFF_SECONDS) + 1):
        gap = time.monotonic() - _RPC_LAST_CALL
        if gap < 0.3:
            time.sleep(0.3 - gap)
        try:
            try:
                with urllib.request.urlopen(request, timeout=10) as response:
                    response_body = response.read()
            except urllib.error.HTTPError as exc:
                if exc.code != 403:
                    raise
                curl = subprocess.run(
                    [
                        "curl",
                        "-s",
                        "-X",
                        "POST",
                        EXPECTED_RPC_URL,
                        "-H",
                        "Content-Type: application/json",
                        "-H",
                        "User-Agent: PolicyPay-HSK-verify/1.0",
                        "--data-binary",
                        body.decode("utf-8"),
                        "--max-time",
                        "15",
                    ],
                    capture_output=True,
                    timeout=15,
                    check=False,
                )
                if curl.returncode != 0 or not curl.stdout:
                    raise OSError(f"curl fallback failed with exit code {curl.returncode} or an empty response")
                response_body = curl.stdout
            except http.client.IncompleteRead as exc:
                if not exc.partial:
                    raise
                response_body = exc.partial
            try:
                payload = json.loads(response_body.decode("utf-8"))
            except (UnicodeDecodeError, ValueError) as exc:
                last_error = exc
                response_body = None
            else:
                break
        except (http.client.IncompleteRead, OSError, ValueError, urllib.error.URLError, subprocess.SubprocessError) as exc:
            last_error = exc
            response_body = None
        _RPC_LAST_CALL = time.monotonic()
        if attempt < len(_RPC_BACKOFF_SECONDS):
            time.sleep(_RPC_BACKOFF_SECONDS[attempt])
    if response_body is None:
        raise DataError(f"RPC {context} request failed: {last_error}")
    _RPC_LAST_CALL = time.monotonic()
    require(isinstance(payload, dict), f"RPC {context} returned a non-object response")
    if "error" in payload:
        raise DataError(f"RPC {context} returned an error: {payload['error']}")
    require("result" in payload and payload["result"] is not None, f"RPC {context} returned no result")
    return payload["result"]


def decode_abi_words(value, count, context):
    require(isinstance(value, str) and RPC_DATA_RE.fullmatch(value), f"RPC {context} returned invalid ABI hex data")
    require(len(value) == 2 + count * 64, f"RPC {context} returned {count} ABI words of the wrong length")
    raw = bytes.fromhex(value[2:])
    return [raw[index * 32 : (index + 1) * 32] for index in range(count)]


def abi_uint(word):
    return int.from_bytes(word, "big")


def abi_address(word, context):
    require(word[:12] == b"\x00" * 12, f"RPC {context} returned a non-canonical ABI address")
    return "0x" + word[12:].hex()


def abi_bool(word, context):
    value = abi_uint(word)
    require(value in (0, 1), f"RPC {context} returned a non-boolean ABI word")
    return bool(value)


def selector(signature):
    return keccak256(signature.encode("ascii"))[:4].hex()


def event_topic0(signature):
    return "0x" + keccak256(signature.encode("ascii")).hex()


def snapshot_block_number(demo):
    transactions = list(demo["setupTransactions"])
    for scenario in demo["scenarios"]:
        transactions.extend(scenario["transactions"])
    return max(int(tx["blockNumber"]) for tx in transactions)


def eth_call(contract, data, context, block_number=None):
    if block_number is None:
        block_number = hex(snapshot_block_number(load_json(DEMO_RUN)))
    return rpc_request(
        "eth_call",
        [{"to": contract, "data": data}, block_number],
        context,
    )


def read_token_balance(token, account, context, block_number=None):
    data = "0x" + selector("balanceOf(address)") + int(account, 16).to_bytes(32, "big").hex()
    result = eth_call(token, data, context, block_number)
    return abi_uint(decode_abi_words(result, 1, context)[0])


def verify_receipt_event(receipt, contract_address, event_signature, context, expected_topics=()):
    logs = receipt.get("logs")
    require(isinstance(logs, list), f"RPC {context}.logs is not an array")
    expected_topic0 = event_topic0(event_signature)
    matching_logs = []
    for log in logs:
        if not isinstance(log, dict):
            continue
        topics = log.get("topics")
        if (
            isinstance(log.get("address"), str)
            and log["address"].lower() == contract_address.lower()
            and isinstance(topics, list)
            and topics
            and isinstance(topics[0], str)
            and topics[0].lower() == expected_topic0
        ):
            matching_logs.append(log)
    require(
        len(matching_logs) == 1,
        f"RPC {context} must contain exactly one {event_signature} log from {contract_address}",
    )
    topics = matching_logs[0]["topics"]
    require(
        len(topics) >= len(expected_topics) + 1,
        f"RPC {context} event has too few indexed topics",
    )
    for index, expected in enumerate(expected_topics, start=1):
        actual = topics[index]
        require(
            isinstance(actual, str) and actual.lower() == expected.lower(),
            f"RPC {context} event topics[{index}] differs from the demo ledger",
        )


def verify_on_chain(facts, demo, decision_records, verify_latest=False):
    snapshot_block = snapshot_block_number(demo)
    require(
        snapshot_block == EXPECTED_SNAPSHOT_BLOCK,
        "Demo snapshot block does not match the frozen block 36268082",
    )
    transactions = [(tx, None) for tx in demo["setupTransactions"]]
    for scenario in demo["scenarios"]:
        transactions.extend((tx, scenario) for tx in scenario["transactions"])
    decision_records_by_log_tx = {}
    for record in decision_records:
        for recorded_tx in record["txs"]:
            if canonical_action(recorded_tx["action"]) != "logDecision":
                continue
            key = recorded_tx["hash"].lower()
            require(key not in decision_records_by_log_tx, "Duplicate logDecision transaction in decisions.json")
            decision_records_by_log_tx[key] = record
    call_block = "latest" if verify_latest else hex(snapshot_block)
    if verify_latest:
        print(f"RPC eth_call verifies current state at latest; the demo snapshot block is {snapshot_block}.")
    else:
        print(f"RPC eth_call verifies snapshot block {snapshot_block} ({call_block}), the maximum demo transaction block.")

    chain_id = rpc_request("eth_chainId", [], "chain ID")
    require(rpc_quantity(chain_id, "chain ID") == EXPECTED_CHAIN_ID, "RPC endpoint is not HSK testnet chain 133")

    for index, (tx, scenario) in enumerate(transactions):
        context = f"demo transaction[{index}] {tx['hash']} receipt"
        receipt = rpc_request("eth_getTransactionReceipt", [tx["hash"]], context)
        require(isinstance(receipt, dict), f"RPC {context} returned a non-object receipt")
        require(rpc_quantity(receipt.get("status"), f"{context}.status") == 1, f"RPC {context} is not successful")
        require(rpc_quantity(receipt.get("blockNumber"), f"{context}.blockNumber") == int(tx["blockNumber"]), f"RPC {context}.blockNumber differs from the demo ledger")
        action = canonical_action(tx["action"])
        require(action in RECEIPT_REQUIREMENTS, f"RPC {context} has unknown action {tx['action']}")
        contract_name, event_signature = RECEIPT_REQUIREMENTS[action]
        contract_address = facts["contracts"][contract_name]["address"]
        receipt_to = receipt.get("to")
        require(
            isinstance(receipt_to, str) and receipt_to.lower() == contract_address.lower(),
            f"RPC {context}.to does not match contracts.{contract_name}.address",
        )
        expected_topics = ()
        if action not in ("createSession", "revokeSession"):
            require(isinstance(scenario, dict), f"RPC {context} has no scenario invoice context")
            if action == "logDecision":
                record = decision_records_by_log_tx.get(tx["hash"].lower())
                require(record is not None, f"RPC {context} has no matching decisions.json logDecision record")
                decision = record["decision"]
                require(
                    decision["invoiceId"] == scenario["invoiceId"],
                    f"RPC {context} decision invoiceId differs from its demo scenario",
                )
                expected_topics = (decision["invoiceId"], decision["decisionHash"])
            else:
                expected_topics = (scenario["invoiceId"],)
        verify_receipt_event(receipt, contract_address, event_signature, context, expected_topics)

    token = facts["contracts"]["token"]["address"]
    vault = facts["contracts"]["vault"]["address"]
    escrow = facts["contracts"]["escrow"]["address"]
    vault_balance = read_token_balance(token, vault, "vault tUSDP balance", call_block)
    require(vault_balance == int(facts["finalBalances"]["vaultTUSDP"]), "RPC vault tUSDP balance differs from finalBalances.vaultTUSDP")
    payee = facts["roles"]["payee"]
    payee_balance = read_token_balance(token, payee, "payee tUSDP balance", call_block)
    require(payee_balance == int(facts["finalBalances"]["payeeTUSDP"]), "RPC payee tUSDP balance differs from finalBalances.payeeTUSDP")

    session_context = "vault session()"
    session_result = eth_call(vault, "0x" + selector("session()"), session_context, call_block)
    words = decode_abi_words(session_result, 7, session_context)
    session = facts["session"]
    actual_agent = abi_address(words[0], f"{session_context}.agentSigner")
    require(actual_agent.lower() == session["agentSigner"].lower(), "RPC session agentSigner differs from facts.session")
    for index, field in enumerate(("totalCap", "perTxCap", "expiry", "spent"), start=1):
        require(abi_uint(words[index]) == int(session[field]), f"RPC session {field} differs from facts.session")
    require(abi_bool(words[5], f"{session_context}.revoked") == session["revoked"], "RPC session revoked differs from facts.session")
    require(abi_bool(words[6], f"{session_context}.active") == session["active"], "RPC session active differs from facts.session")

    for label, invoice in facts["invoices"].items():
        context = f"invoice {label} ({invoice['invoiceId']})"
        data = "0x" + selector("invoices(bytes32)") + invoice["invoiceId"][2:]
        result = eth_call(escrow, data, context, call_block)
        words = decode_abi_words(result, 7, context)
        require(f"0x{words[0].hex()}" == invoice["invoiceId"].lower(), f"RPC {context}.invoiceId differs from facts.invoices")
        actual_payee = abi_address(words[1], f"{context}.payee")
        require(actual_payee.lower() == invoice["payee"].lower(), f"RPC {context}.payee differs from facts.invoices")
        require(abi_uint(words[2]) == int(invoice["amount"]), f"RPC {context}.amount differs from facts.invoices")
        require(abi_uint(words[3]) == int(invoice["dueTimestamp"]), f"RPC {context}.dueTimestamp differs from facts.invoices")
        require(abi_uint(words[4]) == int(invoice["fundedAt"]), f"RPC {context}.fundedAt differs from facts.invoices")
        require(abi_uint(words[5]) == int(invoice["challengeDeadline"]), f"RPC {context}.challengeDeadline differs from facts.invoices")
        require(abi_uint(words[6]) == invoice["status"], f"RPC {context}.status differs from facts.invoices")


def main():
    try:
        self_test_keccak()
        parser = argparse.ArgumentParser(description=__doc__)
        parser.add_argument(
            "--verify-rpc",
            action="store_true",
            help="verify ledger facts at the demo snapshot block by default; post-snapshot state is not queried",
        )
        parser.add_argument(
            "--verify-latest",
            action="store_true",
            help="verify current chain state at latest instead of the snapshot; later demo state drift is an expected failure",
        )
        args = parser.parse_args()
        facts = load_json(VERIFIED_FACTS)
        demo = load_json(DEMO_RUN)
        decision_records = load_json(DECISIONS)
        data = build_data(facts, demo, decision_records)
        if args.verify_rpc or args.verify_latest:
            verify_on_chain(facts, demo, decision_records, verify_latest=args.verify_latest)
        generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        header = (
            f"// Generated {generated_at} by tools/gen_frontend_data.py.\n"
            f"// Sources: {', '.join(SOURCE_NAMES)}.\n"
        )
        payload = json.dumps(data, ensure_ascii=False, indent=2)
        OUTPUT.write_text(f"{header}window.POLICYPAY_DATA = {payload};\n", encoding="utf-8")
    except (DataError, OSError, KeyError, TypeError, ValueError) as exc:
        print(f"gen_frontend_data.py: error: {exc}", file=sys.stderr)
        return 1
    print(f"Wrote {OUTPUT.relative_to(ROOT)} from 3 validated source files.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
