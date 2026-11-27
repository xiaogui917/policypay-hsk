// Generated 2026-11-26T23:31:07Z by tools/gen_frontend_data.py.
// Sources: frontend/verified-facts.json, agent/ledger/demo-run-2026-11-27.json, agent/ledger/decisions.json.
window.POLICYPAY_DATA = {
  "chain": {
    "chainId": 133,
    "explorer": "https://testnet-explorer.hskchain.net",
    "mainnetChainId": 177,
    "mainnetNote": "本次不碰主网 177",
    "name": "HSK Chain Testnet",
    "rpc": "https://testnet.hsk.xyz"
  },
  "contracts": {
    "deployExtraTxs": {
      "approveEscrow": "0x74c1fc223cf07f06c25b04b87a7d504d6ea6e096fde3682c94fe2ba74e3a5481",
      "mint": "0x359de2e59693768b82a4c6dade042b991cb65ac0df3ebb2d2fcbfbd0fb788e27",
      "mintBlock": 36267190,
      "approveEscrowBlock": 36267190
    },
    "escrow": {
      "address": "0x8B1b6B427d4164e6e206022878ac5bA27B289C11",
      "deployGas": 920220,
      "deployTx": "0xca53b726511384bdc1139083d66290e3c329bd144cfa6451532f5f704904d669",
      "name": "InvoiceEscrow",
      "deployBlock": 36267190
    },
    "token": {
      "address": "0x87F0eBf4FC10AD8e69726900c97032456104751B",
      "deployGas": 1144324,
      "deployTx": "0x783922843b49769f83610c4f35eaac3e01c41edafe295dc96765765eb05e61ca",
      "name": "MockToken (tUSDP, 6 decimals, DEMO ONLY)",
      "deployBlock": 36267190
    },
    "vault": {
      "address": "0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D",
      "deployGas": 1468116,
      "deployTx": "0x75fe7c677621056de2f9343f7afa20fdbf5f0ceedee3872766832d8a70f6b175",
      "name": "PolicyVault",
      "deployBlock": 36267190
    }
  },
  "faucet": {
    "amountHSK": "0.1",
    "block": 36267088,
    "note": "页面按钮写 1 HSK，链上实到 0.1 HSK；24 小时限领一次，下次可领 2026-11-28 03:20 HKT 后",
    "tx": "0x3c67b1718245639fdf636d809645361d3b9e3782d71542459ef493915beed11b",
    "url": "https://faucet.hskchain.net/faucet"
  },
  "roles": {
    "agent": "0x006F279A7F170f6438d52bb6bdb0e179877b7E0F",
    "attacker": "0x30064BcA504F23cA0c66b5f9868E7891280DAB7A",
    "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
    "payer": "0x4a29a76EC4D23E00A434451b651C18a21C54fD2D"
  },
  "session": {
    "active": false,
    "agentSigner": "0x006F279A7F170f6438d52bb6bdb0e179877b7E0F",
    "createSessionBlock": 36268047,
    "createSessionTx": "0x3ef639a79b685c8d358865af98abd44e4cfab674f0b874af89bfb8c61173976a",
    "expiry": 1798314746,
    "expiryHKT": "2026-12-27 03:52",
    "payees": [
      "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d"
    ],
    "perTxCap": "40000000",
    "remainingCapNote": "remainingCap() 返回 0 是因为 session 已撤销（合约逻辑：revoked 或 !active 或过期时返回 0）；算术剩余 = totalCap - spent = 60,000,000",
    "remainingCapOnChain": "0",
    "revokeSessionTx": "0x41ebba80cdd8002ca1a7d5385dd0fb5e70c98a3234b5f8812b7529a93e3ac080",
    "revoked": true,
    "spent": "20000000",
    "totalCap": "80000000",
    "arithmeticRemaining": "60000000",
    "totalCapHuman": "80.00 tUSDP",
    "perTxCapHuman": "40.00 tUSDP",
    "spentHuman": "20.00 tUSDP",
    "remainingCapOnChainHuman": "0.00 tUSDP",
    "arithmeticRemainingHuman": "60.00 tUSDP",
    "createSessionTransaction": {
      "action": "createSession",
      "hash": "0x3ef639a79b685c8d358865af98abd44e4cfab674f0b874af89bfb8c61173976a",
      "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x3ef639a79b685c8d358865af98abd44e4cfab674f0b874af89bfb8c61173976a",
      "status": "success",
      "blockNumber": "36268047"
    },
    "revokeSessionTransaction": {
      "action": "S6 revokeSession",
      "hash": "0x41ebba80cdd8002ca1a7d5385dd0fb5e70c98a3234b5f8812b7529a93e3ac080",
      "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x41ebba80cdd8002ca1a7d5385dd0fb5e70c98a3234b5f8812b7529a93e3ac080",
      "status": "success",
      "blockNumber": "36268080"
    }
  },
  "finalBalances": {
    "agentHSK": "0.004485398078518909",
    "agentHSKWei": "4485398078518909",
    "deployerHSK": "0.029183192782947352",
    "deployerHSKWei": "29183192782947352",
    "payeeReceivedTotal": "10000000",
    "payeeTUSDP": "10000000",
    "vaultTUSDP": "99950000000",
    "payeeReceivedTotalHuman": "10.00 tUSDP",
    "payeeTUSDPHuman": "10.00 tUSDP",
    "vaultTUSDPHuman": "99950.00 tUSDP"
  },
  "scenarios": [
    {
      "id": "S1",
      "title": "正常托管放款",
      "invoiceId": "0xb3e97f40fa43e5f4e347b917486c326cd56beb6589bd9112d50021ddc1f57e7f",
      "expectedOutcome": 0,
      "status": "completed",
      "transactions": [
        {
          "action": "S1 createInvoice",
          "hash": "0x88273ac90edc441da5b8775e4c95f8b76aa18c3abbfb7a6d97c16839636b5d5c",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x88273ac90edc441da5b8775e4c95f8b76aa18c3abbfb7a6d97c16839636b5d5c",
          "status": "success",
          "blockNumber": "36268049"
        },
        {
          "action": "payInvoice",
          "hash": "0x1e091b73ffaa5b701c398e209798c29719e2f8059e619ef0502875593725d857",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x1e091b73ffaa5b701c398e209798c29719e2f8059e619ef0502875593725d857",
          "status": "success",
          "blockNumber": "36268052"
        },
        {
          "action": "logDecision",
          "hash": "0xae5e79905c0b95c47602bee68d55a53bc657ff6d8d6030c2884b9706b8137d90",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0xae5e79905c0b95c47602bee68d55a53bc657ff6d8d6030c2884b9706b8137d90",
          "status": "success",
          "blockNumber": "36268054"
        },
        {
          "action": "S1 confirmDelivery",
          "hash": "0xbfa1f09922ef4c8e0511589f0d3e96c448aa91f2da7bd32f0a25bf96308d4a4b",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0xbfa1f09922ef4c8e0511589f0d3e96c448aa91f2da7bd32f0a25bf96308d4a4b",
          "status": "success",
          "blockNumber": "36268056"
        }
      ],
      "decision": {
        "invoiceId": "0xb3e97f40fa43e5f4e347b917486c326cd56beb6589bd9112d50021ddc1f57e7f",
        "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
        "amount": "10000000",
        "dueTimestamp": 1796327546,
        "outcome": 0,
        "reason": "全部链上检查通过，批准支付",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": true,
          "sessionValid": true,
          "payeeAllowed": true,
          "withinPerTxCap": true,
          "withinRemainingCap": true,
          "vaultHasBalance": true,
          "invoiceNotExpired": true
        },
        "decisionHash": "0x087c4024f838985a0fe3047bf1d589f258c273515c9e2822932ab78852a239e4",
        "decidedAt": "2026-11-26T19:52:36.178Z",
        "amountHuman": "10.00 tUSDP"
      },
      "outcome": 0,
      "verification": {
        "invoiceStatus": "Released",
        "payeeBalanceBefore": "0",
        "payeeBalanceAfter": "10000000",
        "payeeBalanceIncrease": "10000000",
        "payeeBalanceBeforeHuman": "0.00 tUSDP",
        "payeeBalanceAfterHuman": "10.00 tUSDP",
        "payeeBalanceIncreaseHuman": "10.00 tUSDP"
      },
      "titleEn": "Escrow payment and release"
    },
    {
      "id": "S2",
      "title": "超单笔上限拒付",
      "invoiceId": "0x67a5018e856b1d4181d17573667e2ffc262c5d842bcc97a4bd212bcdf5d5dcde",
      "expectedOutcome": 1,
      "status": "completed",
      "transactions": [
        {
          "action": "S2 createInvoice",
          "hash": "0x4060c19f2505b3943729a71a1505ce60a3d6bda97bfa433660fab2590750dee8",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x4060c19f2505b3943729a71a1505ce60a3d6bda97bfa433660fab2590750dee8",
          "status": "success",
          "blockNumber": "36268058"
        },
        {
          "action": "logDecision",
          "hash": "0x420f62f58535e916960b2a90b2b10331abb24e39bc07363d3d79b1db39bf02bf",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x420f62f58535e916960b2a90b2b10331abb24e39bc07363d3d79b1db39bf02bf",
          "status": "success",
          "blockNumber": "36268060"
        }
      ],
      "decision": {
        "invoiceId": "0x67a5018e856b1d4181d17573667e2ffc262c5d842bcc97a4bd212bcdf5d5dcde",
        "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
        "amount": "50000000",
        "dueTimestamp": 1796327546,
        "outcome": 1,
        "reason": "发票金额超过 session 单笔上限",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": true,
          "sessionValid": true,
          "payeeAllowed": true,
          "withinPerTxCap": false,
          "withinRemainingCap": false,
          "vaultHasBalance": false,
          "invoiceNotExpired": false
        },
        "decisionHash": "0x7d32edb770484351378ed7da80eee2d6dc553b95b382bb314554d30c2678de65",
        "decidedAt": "2026-11-26T19:52:52.799Z",
        "amountHuman": "50.00 tUSDP"
      },
      "outcome": 1,
      "verification": {
        "payInvoiceAttempted": false
      },
      "titleEn": "Rejected: exceeds the per-transaction cap"
    },
    {
      "id": "S3",
      "title": "非白名单拒付",
      "invoiceId": "0xdd9e769eecc6092a2e1c136fde52fd9d4f98eedf1164d89ab59b68e77fedc41a",
      "expectedOutcome": 3,
      "status": "completed",
      "transactions": [
        {
          "action": "S3 createInvoice",
          "hash": "0x2bfdab0af3d8b20c3a46bb3416f5f997712bfdbabdd0c4b1a4b0f36144ccf90a",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x2bfdab0af3d8b20c3a46bb3416f5f997712bfdbabdd0c4b1a4b0f36144ccf90a",
          "status": "success",
          "blockNumber": "36268062"
        },
        {
          "action": "logDecision",
          "hash": "0xed99ee61c0a21984859c54d294228a2ab55c2e01925b0bb52e63e8a6698aa715",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0xed99ee61c0a21984859c54d294228a2ab55c2e01925b0bb52e63e8a6698aa715",
          "status": "success",
          "blockNumber": "36268065"
        }
      ],
      "decision": {
        "invoiceId": "0xdd9e769eecc6092a2e1c136fde52fd9d4f98eedf1164d89ab59b68e77fedc41a",
        "payee": "0x30064BcA504F23cA0c66b5f9868E7891280DAB7A",
        "amount": "10000000",
        "dueTimestamp": 1796327546,
        "outcome": 3,
        "reason": "收款人不在 session 白名单",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": true,
          "sessionValid": true,
          "payeeAllowed": false,
          "withinPerTxCap": false,
          "withinRemainingCap": false,
          "vaultHasBalance": false,
          "invoiceNotExpired": false
        },
        "decisionHash": "0x7abf370027b608dc932a4b585f0722ccc6eb1556fd24a6fd97df504474e9b560",
        "decidedAt": "2026-11-26T19:53:01.411Z",
        "amountHuman": "10.00 tUSDP"
      },
      "outcome": 3,
      "verification": {
        "payInvoiceAttempted": false
      },
      "titleEn": "Rejected: payee is not whitelisted"
    },
    {
      "id": "S4",
      "title": "重复提交拒付",
      "invoiceId": "0xb3e97f40fa43e5f4e347b917486c326cd56beb6589bd9112d50021ddc1f57e7f",
      "expectedOutcome": 4,
      "status": "completed",
      "transactions": [
        {
          "action": "logDecision",
          "hash": "0x89998bbd21057ea9169238b7e43c8d87ccb2da32fa0a82e8fdd11bf591dfb31a",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x89998bbd21057ea9169238b7e43c8d87ccb2da32fa0a82e8fdd11bf591dfb31a",
          "status": "success",
          "blockNumber": "36268067"
        }
      ],
      "decision": {
        "invoiceId": "0xb3e97f40fa43e5f4e347b917486c326cd56beb6589bd9112d50021ddc1f57e7f",
        "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
        "amount": "10000000",
        "dueTimestamp": 1796327546,
        "outcome": 4,
        "reason": "发票链上状态不是 Open，视为已处理或重复提交",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": false,
          "sessionValid": false,
          "payeeAllowed": false,
          "withinPerTxCap": false,
          "withinRemainingCap": false,
          "vaultHasBalance": false,
          "invoiceNotExpired": false
        },
        "decisionHash": "0xc4f4bd6771580d4dad0beb84d0002d1a00f696d0a4462cc8b5142d583733331e",
        "decidedAt": "2026-11-26T19:53:05.836Z",
        "amountHuman": "10.00 tUSDP"
      },
      "outcome": 4,
      "verification": {
        "payInvoiceAttempted": false,
        "reusedInvoice": "D1"
      },
      "titleEn": "Rejected: duplicate submission"
    },
    {
      "id": "S5",
      "title": "争议退款",
      "invoiceId": "0xe1219fc824dda2fd71fbb50124de08d7be38e4e9aa1fb3bc903fa97b82ee6239",
      "expectedOutcome": 0,
      "status": "completed",
      "transactions": [
        {
          "action": "S5 createInvoice",
          "hash": "0xb648f8b623341a6510427054f9a08277bc81f8fe22f8d53359a5802c370ef8e4",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0xb648f8b623341a6510427054f9a08277bc81f8fe22f8d53359a5802c370ef8e4",
          "status": "success",
          "blockNumber": "36268069"
        },
        {
          "action": "payInvoice",
          "hash": "0x5a056510c1237d96bc0298bd01764a5d23beda58ddc1de80efc8e555651eb99b",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x5a056510c1237d96bc0298bd01764a5d23beda58ddc1de80efc8e555651eb99b",
          "status": "success",
          "blockNumber": "36268072"
        },
        {
          "action": "logDecision",
          "hash": "0xd73ee8f0d5c4ddf397700e05e711c3fe0ea00d8add410964eec13730096d5ccd",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0xd73ee8f0d5c4ddf397700e05e711c3fe0ea00d8add410964eec13730096d5ccd",
          "status": "success",
          "blockNumber": "36268074"
        },
        {
          "action": "S5 raiseDispute",
          "hash": "0x2086351a20d68aa545d1e5f7d6084455a67aa1008c483b134d3879e86952e58b",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x2086351a20d68aa545d1e5f7d6084455a67aa1008c483b134d3879e86952e58b",
          "status": "success",
          "blockNumber": "36268076"
        },
        {
          "action": "S5 resolveDispute(false)",
          "hash": "0x1d5ef296045336a9b8a1b611e4559bc8a00a57513f24e749fc3b3e8604c62254",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x1d5ef296045336a9b8a1b611e4559bc8a00a57513f24e749fc3b3e8604c62254",
          "status": "success",
          "blockNumber": "36268078"
        }
      ],
      "decision": {
        "invoiceId": "0xe1219fc824dda2fd71fbb50124de08d7be38e4e9aa1fb3bc903fa97b82ee6239",
        "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
        "amount": "10000000",
        "dueTimestamp": 1796327546,
        "outcome": 0,
        "reason": "全部链上检查通过，批准支付",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": true,
          "sessionValid": true,
          "payeeAllowed": true,
          "withinPerTxCap": true,
          "withinRemainingCap": true,
          "vaultHasBalance": true,
          "invoiceNotExpired": true
        },
        "decisionHash": "0x18b9bec14d05521730ae99875bee472712ec0a8574f07f23cb28d8858f8b6c9d",
        "decidedAt": "2026-11-26T19:53:15.408Z",
        "amountHuman": "10.00 tUSDP"
      },
      "outcome": 0,
      "verification": {
        "invoiceStatus": "Refunded",
        "vaultBalanceBefore": "99950000000",
        "vaultBalanceAfterFunding": "99940000000",
        "vaultBalanceAfterRefund": "99950000000",
        "vaultBalanceRecovery": "10000000",
        "vaultBalanceBeforeHuman": "99950.00 tUSDP",
        "vaultBalanceAfterFundingHuman": "99940.00 tUSDP",
        "vaultBalanceAfterRefundHuman": "99950.00 tUSDP",
        "vaultBalanceRecoveryHuman": "10.00 tUSDP"
      },
      "titleEn": "Dispute and refund"
    },
    {
      "id": "S6",
      "title": "撤销后立即阻断",
      "invoiceId": "0xf3161e8430b6d18519576fda14f3d84c84ca51a1e5c674d62dec99fed8b0a55f",
      "expectedOutcome": 7,
      "status": "completed",
      "transactions": [
        {
          "action": "S6 revokeSession",
          "hash": "0x41ebba80cdd8002ca1a7d5385dd0fb5e70c98a3234b5f8812b7529a93e3ac080",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x41ebba80cdd8002ca1a7d5385dd0fb5e70c98a3234b5f8812b7529a93e3ac080",
          "status": "success",
          "blockNumber": "36268080"
        },
        {
          "action": "S6 createInvoice",
          "hash": "0x864920c1f81fee509380a835cb94a8dc2f491fcd076b5d92f2efeb5385716ce7",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x864920c1f81fee509380a835cb94a8dc2f491fcd076b5d92f2efeb5385716ce7",
          "status": "success",
          "blockNumber": "36268082"
        }
      ],
      "decision": {
        "invoiceId": "0xf3161e8430b6d18519576fda14f3d84c84ca51a1e5c674d62dec99fed8b0a55f",
        "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
        "amount": "10000000",
        "dueTimestamp": 1796327546,
        "outcome": 7,
        "reason": "session 不存在、已撤销或未激活；logDecision 无法上链，仅链下记录",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": true,
          "sessionValid": false,
          "payeeAllowed": false,
          "withinPerTxCap": false,
          "withinRemainingCap": false,
          "vaultHasBalance": false,
          "invoiceNotExpired": false
        },
        "decisionHash": "0xa7bc234f36f13d430ec47d73f4b191aa9a17cbda420302e73fb256ca7d8adf0e",
        "decidedAt": "2026-11-26T19:53:40.495Z",
        "simulation": {
          "success": false,
          "revertReason": "SessionIsRevoked"
        },
        "amountHuman": "10.00 tUSDP"
      },
      "outcome": 7,
      "simulation": {
        "success": false,
        "revertReason": "SessionIsRevoked"
      },
      "verification": {
        "relayerTransactions": 0,
        "offchainReason": "session 已撤销，logDecision 无法上链；仅链下记录并保留 simulatePay revert 证据"
      },
      "titleEn": "Revocation blocks the next payment"
    }
  ],
  "decisions": [
    {
      "recordedAt": "2026-11-26T19:52:43.744Z",
      "decision": {
        "invoiceId": "0xb3e97f40fa43e5f4e347b917486c326cd56beb6589bd9112d50021ddc1f57e7f",
        "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
        "amount": "10000000",
        "dueTimestamp": 1796327546,
        "outcome": 0,
        "reason": "全部链上检查通过，批准支付",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": true,
          "sessionValid": true,
          "payeeAllowed": true,
          "withinPerTxCap": true,
          "withinRemainingCap": true,
          "vaultHasBalance": true,
          "invoiceNotExpired": true
        },
        "decisionHash": "0x087c4024f838985a0fe3047bf1d589f258c273515c9e2822932ab78852a239e4",
        "decidedAt": "2026-11-26T19:52:36.178Z",
        "amountHuman": "10.00 tUSDP"
      },
      "txs": [
        {
          "action": "payInvoice",
          "hash": "0x1e091b73ffaa5b701c398e209798c29719e2f8059e619ef0502875593725d857",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x1e091b73ffaa5b701c398e209798c29719e2f8059e619ef0502875593725d857",
          "status": "success",
          "blockNumber": "36268052"
        },
        {
          "action": "logDecision",
          "hash": "0xae5e79905c0b95c47602bee68d55a53bc657ff6d8d6030c2884b9706b8137d90",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0xae5e79905c0b95c47602bee68d55a53bc657ff6d8d6030c2884b9706b8137d90",
          "status": "success",
          "blockNumber": "36268054"
        }
      ]
    },
    {
      "recordedAt": "2026-11-26T19:52:56.048Z",
      "decision": {
        "invoiceId": "0x67a5018e856b1d4181d17573667e2ffc262c5d842bcc97a4bd212bcdf5d5dcde",
        "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
        "amount": "50000000",
        "dueTimestamp": 1796327546,
        "outcome": 1,
        "reason": "发票金额超过 session 单笔上限",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": true,
          "sessionValid": true,
          "payeeAllowed": true,
          "withinPerTxCap": false,
          "withinRemainingCap": false,
          "vaultHasBalance": false,
          "invoiceNotExpired": false
        },
        "decisionHash": "0x7d32edb770484351378ed7da80eee2d6dc553b95b382bb314554d30c2678de65",
        "decidedAt": "2026-11-26T19:52:52.799Z",
        "amountHuman": "50.00 tUSDP"
      },
      "txs": [
        {
          "action": "logDecision",
          "hash": "0x420f62f58535e916960b2a90b2b10331abb24e39bc07363d3d79b1db39bf02bf",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x420f62f58535e916960b2a90b2b10331abb24e39bc07363d3d79b1db39bf02bf",
          "status": "success",
          "blockNumber": "36268060"
        }
      ]
    },
    {
      "recordedAt": "2026-11-26T19:53:05.537Z",
      "decision": {
        "invoiceId": "0xdd9e769eecc6092a2e1c136fde52fd9d4f98eedf1164d89ab59b68e77fedc41a",
        "payee": "0x30064BcA504F23cA0c66b5f9868E7891280DAB7A",
        "amount": "10000000",
        "dueTimestamp": 1796327546,
        "outcome": 3,
        "reason": "收款人不在 session 白名单",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": true,
          "sessionValid": true,
          "payeeAllowed": false,
          "withinPerTxCap": false,
          "withinRemainingCap": false,
          "vaultHasBalance": false,
          "invoiceNotExpired": false
        },
        "decisionHash": "0x7abf370027b608dc932a4b585f0722ccc6eb1556fd24a6fd97df504474e9b560",
        "decidedAt": "2026-11-26T19:53:01.411Z",
        "amountHuman": "10.00 tUSDP"
      },
      "txs": [
        {
          "action": "logDecision",
          "hash": "0xed99ee61c0a21984859c54d294228a2ab55c2e01925b0bb52e63e8a6698aa715",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0xed99ee61c0a21984859c54d294228a2ab55c2e01925b0bb52e63e8a6698aa715",
          "status": "success",
          "blockNumber": "36268065"
        }
      ]
    },
    {
      "recordedAt": "2026-11-26T19:53:10.042Z",
      "decision": {
        "invoiceId": "0xb3e97f40fa43e5f4e347b917486c326cd56beb6589bd9112d50021ddc1f57e7f",
        "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
        "amount": "10000000",
        "dueTimestamp": 1796327546,
        "outcome": 4,
        "reason": "发票链上状态不是 Open，视为已处理或重复提交",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": false,
          "sessionValid": false,
          "payeeAllowed": false,
          "withinPerTxCap": false,
          "withinRemainingCap": false,
          "vaultHasBalance": false,
          "invoiceNotExpired": false
        },
        "decisionHash": "0xc4f4bd6771580d4dad0beb84d0002d1a00f696d0a4462cc8b5142d583733331e",
        "decidedAt": "2026-11-26T19:53:05.836Z",
        "amountHuman": "10.00 tUSDP"
      },
      "txs": [
        {
          "action": "logDecision",
          "hash": "0x89998bbd21057ea9169238b7e43c8d87ccb2da32fa0a82e8fdd11bf591dfb31a",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x89998bbd21057ea9169238b7e43c8d87ccb2da32fa0a82e8fdd11bf591dfb31a",
          "status": "success",
          "blockNumber": "36268067"
        }
      ]
    },
    {
      "recordedAt": "2026-11-26T19:53:23.989Z",
      "decision": {
        "invoiceId": "0xe1219fc824dda2fd71fbb50124de08d7be38e4e9aa1fb3bc903fa97b82ee6239",
        "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
        "amount": "10000000",
        "dueTimestamp": 1796327546,
        "outcome": 0,
        "reason": "全部链上检查通过，批准支付",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": true,
          "sessionValid": true,
          "payeeAllowed": true,
          "withinPerTxCap": true,
          "withinRemainingCap": true,
          "vaultHasBalance": true,
          "invoiceNotExpired": true
        },
        "decisionHash": "0x18b9bec14d05521730ae99875bee472712ec0a8574f07f23cb28d8858f8b6c9d",
        "decidedAt": "2026-11-26T19:53:15.408Z",
        "amountHuman": "10.00 tUSDP"
      },
      "txs": [
        {
          "action": "payInvoice",
          "hash": "0x5a056510c1237d96bc0298bd01764a5d23beda58ddc1de80efc8e555651eb99b",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0x5a056510c1237d96bc0298bd01764a5d23beda58ddc1de80efc8e555651eb99b",
          "status": "success",
          "blockNumber": "36268072"
        },
        {
          "action": "logDecision",
          "hash": "0xd73ee8f0d5c4ddf397700e05e711c3fe0ea00d8add410964eec13730096d5ccd",
          "explorerUrl": "https://testnet-explorer.hskchain.net/tx/0xd73ee8f0d5c4ddf397700e05e711c3fe0ea00d8add410964eec13730096d5ccd",
          "status": "success",
          "blockNumber": "36268074"
        }
      ]
    },
    {
      "recordedAt": "2026-11-26T19:53:41.045Z",
      "decision": {
        "invoiceId": "0xf3161e8430b6d18519576fda14f3d84c84ca51a1e5c674d62dec99fed8b0a55f",
        "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
        "amount": "10000000",
        "dueTimestamp": 1796327546,
        "outcome": 7,
        "reason": "session 不存在、已撤销或未激活；logDecision 无法上链，仅链下记录",
        "checks": {
          "validFormat": true,
          "invoiceRegistered": true,
          "invoiceOpen": true,
          "sessionValid": false,
          "payeeAllowed": false,
          "withinPerTxCap": false,
          "withinRemainingCap": false,
          "vaultHasBalance": false,
          "invoiceNotExpired": false
        },
        "decisionHash": "0xa7bc234f36f13d430ec47d73f4b191aa9a17cbda420302e73fb256ca7d8adf0e",
        "decidedAt": "2026-11-26T19:53:40.495Z",
        "simulation": {
          "success": false,
          "revertReason": "SessionIsRevoked"
        },
        "amountHuman": "10.00 tUSDP"
      },
      "txs": []
    }
  ],
  "invoices": {
    "D1": {
      "amount": "10000000",
      "challengeDeadline": 1795981960,
      "dueHKT": "2026-12-04 03:52",
      "dueTimestamp": 1796327546,
      "fundedAt": 1795722760,
      "invoiceId": "0xb3e97f40fa43e5f4e347b917486c326cd56beb6589bd9112d50021ddc1f57e7f",
      "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
      "status": 2,
      "statusName": "Released",
      "amountHuman": "10.00 tUSDP",
      "fundedAtHKT": "2026-11-27 03:52:40 HKT",
      "challengeDeadlineHKT": "2026-11-30 03:52:40 HKT"
    },
    "D2": {
      "amount": "50000000",
      "challengeDeadline": 0,
      "dueHKT": "2026-12-04 03:52",
      "dueTimestamp": 1796327546,
      "fundedAt": 0,
      "invoiceId": "0x67a5018e856b1d4181d17573667e2ffc262c5d842bcc97a4bd212bcdf5d5dcde",
      "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
      "status": 0,
      "statusName": "Open",
      "amountHuman": "50.00 tUSDP"
    },
    "D3": {
      "amount": "10000000",
      "challengeDeadline": 0,
      "dueHKT": "2026-12-04 03:52",
      "dueTimestamp": 1796327546,
      "fundedAt": 0,
      "invoiceId": "0xdd9e769eecc6092a2e1c136fde52fd9d4f98eedf1164d89ab59b68e77fedc41a",
      "payee": "0x30064BcA504F23cA0c66b5f9868E7891280DAB7A",
      "status": 0,
      "statusName": "Open",
      "amountHuman": "10.00 tUSDP"
    },
    "D5": {
      "amount": "10000000",
      "challengeDeadline": 1795982000,
      "dueHKT": "2026-12-04 03:52",
      "dueTimestamp": 1796327546,
      "fundedAt": 1795722800,
      "invoiceId": "0xe1219fc824dda2fd71fbb50124de08d7be38e4e9aa1fb3bc903fa97b82ee6239",
      "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
      "status": 3,
      "statusName": "Refunded",
      "amountHuman": "10.00 tUSDP",
      "fundedAtHKT": "2026-11-27 03:53:20 HKT",
      "challengeDeadlineHKT": "2026-11-30 03:53:20 HKT"
    },
    "D6": {
      "amount": "10000000",
      "challengeDeadline": 0,
      "dueHKT": "2026-12-04 03:52",
      "dueTimestamp": 1796327546,
      "fundedAt": 0,
      "invoiceId": "0xf3161e8430b6d18519576fda14f3d84c84ca51a1e5c674d62dec99fed8b0a55f",
      "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
      "status": 0,
      "statusName": "Open",
      "amountHuman": "10.00 tUSDP"
    }
  },
  "outcomeNames": {
    "0": "APPROVED",
    "1": "REJECTED_EXCEEDS_PER_TX_CAP",
    "2": "REJECTED_EXCEEDS_TOTAL_CAP",
    "3": "REJECTED_NOT_PAYEE",
    "4": "REJECTED_DUPLICATE",
    "5": "REJECTED_EXPIRED",
    "6": "REJECTED_INSUFFICIENT_VAULT_BALANCE",
    "7": "REJECTED_SESSION_INVALID",
    "8": "REJECTED_INVOICE_NOT_FOUND"
  },
  "escrowStatusNames": [
    "Open",
    "Funded",
    "Released",
    "Refunded",
    "Disputed",
    "Cancelled"
  ],
  "meta": {
    "demoFinishedAtHKT": "2026-11-27 03:53:41",
    "demoFinishedAtUTC": "2026-11-26T19:53:41.061Z",
    "note": "本文件只记实测值。所有地址/tx 均引自 hsk/project/DEPLOY.md §9–§10 与 hsk/agent/ledger/；链上终态由 cast 于 2026-11-27 约 03:57 HKT 直查 RPC 复核。金额单位 tUSDP（6 位精度），HSK 金额为 wei 换算。",
    "snapshotAtHKT": "2026-11-27 03:57"
  }
};
