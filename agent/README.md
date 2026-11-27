# PolicyPay Relayer

PolicyPay 是一个由合约会话钥匙约束 Agent 自主付款、并用托管与链上决策哈希完成 A2A 结算的 relayer 演示。

## 架构与决策流程

发票 JSON → relayer 逐条读取链上状态并决策 → 批准时先 `payInvoice`、成功后 `logDecision` → InvoiceEscrow 托管 → payer 确认交付后放款，或争议处理后退款。拒绝时保留 `decisionHash`；session 无效导致无法上链时，只保留链下记录。

`decide(invoice)` 按固定顺序执行：

1. 校验 JSON 字段格式；格式错误直接报错，不发送交易。
2. 读取 `escrow.invoices(invoiceId)`：零地址表示未登记（outcome 8），非 Open 表示重复或已处理（outcome 4）。
3. 读取 `vault.session()` 和最新区块时间：未激活、已撤销或 session 过期均为 outcome 7，只写链下记录。
4. 读取 `isPayeeAllowed(payee)`，不在白名单为 outcome 3。
5. 校验 `amount <= perTxCap`，否则为 outcome 1。
6. 读取 `remainingCap()`，超额为 outcome 2。
7. 读取 vault 的 tUSDP 余额，不足为 outcome 6。
8. 对照最新区块时间检查 `dueTimestamp`，发票过期为 outcome 5。
9. 全部通过为 outcome 0。

批准的执行顺序严格为 `payInvoice` → 等待成功 receipt → `logDecision(0)` → 等待成功 receipt；前者失败则绝不发送后者。outcome 1–6、8 只发送 `logDecision`，outcome 7 不发送任何 relayer 交易。`simulatePay` 通过 `eth_call` 模拟 `payInvoice` 并返回 revert 原因，不发送交易。

## HSK Chain 测试网与实测合约

| 项目 | 值 |
| --- | --- |
| Chain ID | **133** |
| RPC | https://testnet.hsk.xyz |
| 浏览器 | https://testnet-explorer.hskchain.net |
| MockToken（tUSDP，6 位精度） | `0x87F0eBf4FC10AD8e69726900c97032456104751B` |
| PolicyVault | `0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D` |
| InvoiceEscrow | `0x8B1b6B427d4164e6e206022878ac5bA27B289C11` |
| Payer | `0x4a29a76EC4D23E00A434451b651C18a21C54fD2D` |
| Agent | `0x006F279A7F170f6438d52bb6bdb0e179877b7E0F` |
| Payee | `0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d` |
| Attacker | `0x30064BcA504F23cA0c66b5f9868E7891280DAB7A` |

演示 session：`totalCap = 80000000`、`perTxCap = 40000000`、有效期为创建时起 30 天、白名单仅含 Payee。金额均以 6 位精度 base units 表示。

## outcome 编码

| outcome | 名称 | 中文说明 |
| ---: | --- | --- |
| 0 | `APPROVED` | 批准支付 |
| 1 | `REJECTED_EXCEEDS_PER_TX_CAP` | 超单笔上限 |
| 2 | `REJECTED_EXCEEDS_TOTAL_CAP` | 超总额度 |
| 3 | `REJECTED_NOT_PAYEE` | 收款人不在白名单 |
| 4 | `REJECTED_DUPLICATE` | 发票已处理过或重复提交 |
| 5 | `REJECTED_EXPIRED` | 发票已过期或 session 已过期 |
| 6 | `REJECTED_INSUFFICIENT_VAULT_BALANCE` | vault 余额不足 |
| 7 | `REJECTED_SESSION_INVALID` | session 不存在、已撤销或未激活；此时 `logDecision` 也会 revert，只能链下记录 |
| 8 | `REJECTED_INVOICE_NOT_FOUND` | 链上无此发票 |

按上述决策顺序，session 过期也归入 outcome 7，以避免尝试必然失败的链上 `logDecision`；outcome 5 用于走到第 8 步时发现的发票过期。

## 可复现的 decisionHash

1. 只选取 `invoiceId`、`payee`、`amount`、`dueTimestamp`、`outcome`、`reason`、`checks`；`checks` 内每项都是布尔值。
2. 对该对象及嵌套对象的所有 key 按字母序递归排序，保持 `amount` 为十进制字符串、`dueTimestamp` 为数字。
3. 使用紧凑 `JSON.stringify`（无空格、无缩进）得到 canonical JSON，再按 UTF-8 编码。
4. 对 UTF-8 字节计算 `keccak256`，结果就是 `decisionHash`。
5. `decidedAt`、已有的 `decisionHash` 和可选的 `simulation` 不参与哈希。

实现位于 `src/relayer.ts` 的 `canonicalDecisionJson` 与 `computeDecisionHash`。任何人对同一份决策对象重新选择上述字段、排序并计算，都会得到同一个 hash；可用这两个导出函数直接复核。

## 安装与运行

```bash
npm install
npm run build
```

私钥只从环境变量读取，值通过安全渠道自行设置，不要写入仓库、命令输出或决策文件：

```bash
export AGENT_PRIVATE_KEY="<你的 HSK 测试网 Agent 私钥>"
export PAYER_PRIVATE_KEY="<你的 HSK 测试网 Payer 私钥>"
```

代码会检查私钥格式及推导地址是否匹配给定角色，但不会打印私钥。`status` 与不带 `--execute` 的 `decide` 不需要私钥；执行决策需要 `AGENT_PRIVATE_KEY`，完整演示同时需要两个 key。

```bash
npm run demo
npm run start -- status
npm run start -- decide <invoice.json>
npm run start -- decide <invoice.json> --execute
```

发票输入示例（字段值应由实际发票提供）：

```json
{
  "invoiceId": "0x<64 位 hex>",
  "payee": "0x831BdadD23e413760E6e464dE0b2A4FaedE2aF1d",
  "amount": "10000000",
  "dueTimestamp": 1798000000,
  "description": "交付说明",
  "payer": "0x4a29a76EC4D23E00A434451b651C18a21C54fD2D"
}
```

每笔决策追加到 `ledger/decisions.json`，并另存为 `ledger/<invoiceId>.json`；完整演示写入 `ledger/demo-run-2026-11-27.json`。

## 演示场景

invoiceId 在代码中由 `keccak256("hsk-p2-demo-D1")` 等同规则生成；S4 重投 D1。

| 场景 | 操作与预期 |
| --- | --- |
| S1 正常托管放款 | D1，Payee，10000000；批准、托管、确认交付，核对 Payee 余额增加 10000000 |
| S2 超单笔上限拒付 | D2，Payee，50000000；outcome 1，只记录决策，不付款 |
| S3 非白名单拒付 | D3，Attacker，10000000；outcome 3，只记录决策，不付款 |
| S4 重复提交拒付 | 重投已 Released 的 D1；outcome 4，只记录决策，不付款 |
| S5 争议退款 | D5，Payee，10000000；批准并托管后争议，`resolveDispute(false)`，核对 vault 余额回升 10000000 |
| S6 撤销后立即阻断 | 最后撤销 session，再建 D6；outcome 7，relayer 零交易，保存 `SessionIsRevoked` 的 `simulatePay` 证据 |

每一步均等待 receipt，且仅接受 `status = success`（即链上 status 1）；任一步失败立即停止并打印已记录步骤及交易链接。

## 安全说明

- 每笔交易发送前都调用 `assertChainId`，只允许 Chain ID **133**；主网 Chain ID **177** 及任何其他网络一律拒绝。
- 测试私钥只用于 HSK 测试网，绝不提交到仓库；`.env` 已加入 `.gitignore`，日志不得打印私钥。
- tUSDP 是无价值的演示 token；主网部署必须替换为官方结算 token，并重新审计合约与 relayer。
- 不读取或修改任何 `.secrets`，不依赖链下缓存代替决策时的链上状态。
