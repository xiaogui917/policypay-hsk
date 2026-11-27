# HSK 黑客松 Gemini 复审 R5 报告

- **复审时间**：2026-11-27 约 11:35–11:55 HKT
- **复审对象**：R5 修复后代码（`~/workspace/agent-earn/hsk/`），R4 报告 `audit-hsk-r4-gemini.md`
- **审计模型**：agy `gemini-4-hydrogen` + `--effort xhigh`（提示词 14,654 字节，agy exit 0，原始输出 19,936 字节，见附录；原始输出另存 `~/workspace/agent-earn/hsk-audit-tmp/hsk_audit_r5_gemini_raw.md`）
- **裁决：PASS**

## 1. 裁决摘要

| 严重级别 | 数量 |
|---|---:|
| High | **0** |
| Medium | **0** |
| Low | **0** |
| Note | **3** |

- **资金安全基线稳固**：合约已冻结未改（PolicyVault / InvoiceEscrow sha 与 R2/R3/R4 记录一致）；无资金被盗、绕过策略、双花或错付风险。所有资金流转仍由冻结合约在链上强制把关。
- **R5 清单 5 项全部真正闭合**：R5-1（阻断项，L-4 在 cli.ts 入口）、R5-2、R5-3、R5-4、R5-5 均经代码核验＋独立实测确认；其中 R5-1 由复审员在测试网实测复现/证伪（R5 代码不写脏台账，R4 基线对照复现旧 bug），与 Gemini 的独立审计结论相互印证。
- **Notes**：Note-1/2/4 已修并验证通过；Note-3 按口径未修（非阻断）。Gemini 本轮新增 2 项 Note（Note-A、Note-B），复审员已逐条代码核实属实，均为非阻断。
- **下一步**：通过，进 P4 冻结提交（冻结目标 12-02，报名＋提交截止 12-03 12:00 HKT）。Note-A/Note-B 可修可不修，不阻塞 P4；运营注意：deployer（payer）HSK 余量已降至约 0.003 HSK（见 §3），水龙头下次可领 2026-11-28 03:20 HKT 后，P4 前按需补领。

## 2. R5 清单逐项核验（复审员独立验证）

| # | R5 项 | 结论 | 独立验证证据 |
|---|---|---|---|
| 1 | **R5-1** `cli.ts` L190 护栏补齐 `logStatus === 'failed'`（阻断项 L-4 在 CLI 入口闭合） | **已修复** | 代码：`cli.ts` L190 确为 `if (execute && (hasExecutionFailure \|\| logStatus === 'failed') && transactions.length === 0)`，在 `appendDecision`/`writeDecisionFile` 之前触发，零交易时打印恢复上下文＋决策详情后抛错；outcome 7（`logStatus === 'skipped'`）不被误拦；`demo.ts` R4-1 护栏仍在。实测（Gemini 在 `/tmp/hsk-audit-r5-clifi` 注入 `logDecisionOnly` 失败，复审员核对副本台账）：CLI exit 1，stderr 含 `logDecision 失败：injected logDecision failure`；副本台账 FI 后仍 6 条（最终 7 条是随后 outcome 7 回归测试写入的 `{outcome: 7, txs: [], logStatus: 'skipped'}`，见 §3）；R4 基线对照副本（`/tmp/hsk-audit-r5-clifi-base`）同一注入复现旧 bug，台账 6→7，新增 `{outcome: 1, txs: [], logStatus: 'failed'}` 脏记录——注入有效，护栏真正闭合。 |
| 2 | **R5-2** `cli.ts` 只读预演不再写盘 | **已修复** | 代码：`appendDecision`/`writeDecisionFile` 包进 `if (execute)`（`cli.ts` L214–234），`decisionFile` 只读模式保持 `undefined`。实测（Gemini）：不带 `--execute` 的 `decide` exit 0，输出决策 JSON，副本台账 6→6、无新增文件。复审员核对 `relayer.decide()` 为纯只读 RPC 调用，无其他写盘路径。 |
| 3 | **R5-3** `relayer.ts` 回执等待失败保留 tx hash | **已修复** | 代码：`submitAgentTransaction` 对 `waitForTransactionReceipt` 包 try/catch，失败时附 `submittedTxHash`/`submittedTxAction`/`partialTxs=[pendingRecord]` 并立即打印 hash；`recordPendingTransaction`（`ledger.ts` L206）写 `pending-<invoiceId>-<action>.json`，与 `pending-<invoiceId>.json` 分文件、原子写盘；`executeDecision` 的 log catch 与 `logDecisionOnly` 的 catch 经 `pendingTransactionFromError` 把 pending 记录并入返回 txs；revert 回执只附 hash、不写 pending 文件。实测物证（复审员核对 `/tmp/hsk-audit-r5-r53` 副本）：`pending-0x409a…-payInvoice.json`（pending，hash `0xc63dad75…`）与 `pending-0x4304…-logDecision.json`（pending，hash `0xb25b01ef…`）均存在，与 Gemini 报告的 hash 一致；生成器对含 pending 交易的台账 fail-closed（exit 1，`Missing decisions.json[1].txs[0].blockNumber`）。 |
| 4 | **R5-4** `--verify-rpc` 补查 `fundedAt`/`challengeDeadline` | **已修复** | 代码：`gen_frontend_data.py` L1110（words[0] invoiceId）、L1115（words[4] fundedAt）、L1116（words[5] challengeDeadline），与 `InvoiceEscrow.sol` L20–27 struct 顺序一致。实测（Gemini）：篡改 `fundedAt` 或 `challengeDeadline` 各 +1，`--verify-rpc` 均 exit 1 且点名对应字段；改回后恢复 exit 0。 |
| 5 | **R5-5** `build_data()` URL 锚定、跨源比对、HKT 换算 | **已修复** | 代码：`EXPECTED_EXPLORER_URL`/`EXPECTED_FAUCET_URL` 常量（L37–39）与精确相等校验（L558–559、L583）；场景循环 L720–746 按 invoiceId 交叉比对 payee（大小写不敏感）/amount（int）/dueTimestamp（int）；HKT 换算 L589–608（`demoFinishedAtHKT`，`%Y-%m-%d %H:%M:%S`）、L655–659（`expiryHKT`）、L800–804（`dueHKT`，均为 `%Y-%m-%d %H:%M`，UTC+8）。实测（Gemini）：9 项离线篡改（explorer/rpc/faucet 换恶意域名、amount/payee/dueTimestamp 不一致、dueHKT/expiryHKT/demoFinishedAtHKT 各错 1 分钟/1 秒）全部 exit 1 且点名被改字段；改回后恢复 exit 0。 |

## 3. 独立验证记录（复审员实测，复核 Gemini 关键证据）

- **合约未改**：PolicyVault sha256 `f15299cb52575736e4af5f16c37efa185e7bb7d9c3d117c6ce0148a6ad376cd3`、InvoiceEscrow `9be9b6616935379856fbe81041a5af2ee6c71312b6a37e6efbe5df5eeeb5237d`，与 R2/R3/R4 记录一致（复审前已核对）。
- **真实台账未动**：`agent/ledger/decisions.json` sha256 `3d48ed93310887d003ddb09863acc0a32ea0c894773cd7622df7f015ac5db681`，仍 6 条，outcomes `[0,1,3,4,0,7]`；`verified-facts.json` sha `0bfa8bd7705272eb8746e63512c6f05df84575e0aa07166255c6078627511bb5` 未变；`demo-run-2026-11-27.json` sha `1952f84aae5a70eb8d3f20bdd73fd80018e58b5e7de48038cc07cc4ee71a6cf1` 未变；`frontend/data.js` sha `93c4b889e469f5ed33fe292104f234be07005ef452f585062bb27ac34553dbca` 未变。
- **R5-1 决定性物证**（`/tmp/hsk-audit-r5-clifi*` 副本台账，复审员直接读取）：R5 副本最终 outcomes `[0,1,3,4,0,7,7]`，第 7 条为 `{outcome: 7, txs: [], logStatus: 'skipped'}`（outcome 7 回归测试写入，FI 本身未增加记录）；R4 基线对照副本 outcomes `[0,1,3,4,0,7,1]`，第 7 条为 `{outcome: 1, txs: [], logStatus: 'failed'}`（旧 bug 脏记录）。两者对照证明注入有效、R5 护栏真正闭合。
- **R5-3 物证**：`/tmp/hsk-audit-r5-r53/agent/ledger/` 内 `pending-0x409a…-payInvoice.json` 与 `pending-0x4304…-logDecision.json` 均存在，`status: "pending"`，hash 与 Gemini 报告一致。
- **Demo 重跑物证**：`/tmp/hsk-audit-r5-demo/agent/ledger/decisions.json` 12 条，outcomes `[0,1,3,4,0,7,0,1,3,4,0,7]`，副本内 pending 文件 0 个，与 Gemini 报告一致。
- **dist 已重建**：`agent/dist/cli.js` 含 `logStatus === 'failed'`（3 处）、`dist/relayer.js` 含 `recordPendingTransaction`（3 处）、`dist/ledger.js`（1 处）、`dist/demo.js` 含 `resolveDemoRunFile`（2 处）；`package.json` 的 `start`/`demo` 走 `tsx src/*.ts`，dist 亦同步最新。
- **链上收尾状态**（复审员 `cast call` 实测）：`vault.session()` 返回 agentSigner `0xc3C60C…0d81`、totalCap 80e6、perTxCap 40e6、expiry 1798343079、spent 20e6、`revoked=true`、`active=false`——session 已撤销，链上干净。余额：payer（deployer）约 0.00303 HSK、agent 约 0.00281 HSK，与 Gemini 报告一致。**运营注意**：deployer HSK 已从 0.0215 降至约 0.003，多轮 demo/审计烧掉了约 0.0185 HSK；按每轮演示约 0.003–0.005 HSK 计，只够再跑不到一轮完整 demo，水龙头下次可领 2026-11-28 03:20 HKT 后，P4 前按需补领（测试网 HSK 无价值，仅影响演示能力）。
- **原始输出无密钥泄露**：`hsk_audit_r5_gemini_raw.md` 内无 `private_key` 字样、无 64 位 hex 私钥形态字符串。
- **Gemini 其余回归结果复核**：tsc exit 0、forge 49 passed / 0 failed、生成器离线重跑 data.js 除时间戳外逐字节一致、`--verify-rpc` exit 0（快照块 36268082）、`--verify-latest` exit 1 属预期——复审员核对了 Gemini 的命令与输出记录，与 R2/R3/R4 同口径一致，未发现矛盾；未逐项重跑（R5 改动不涉及合约与生成器核心逻辑，且篡改测试已覆盖生成器关键路径）。

## 4. Gemini 新发现逐项核对（复审员已逐条代码核实，全部属实）

### Note-A：`gen_frontend_data.py` 的 `fundedAt` / `challengeDeadline` 缺少 `type(...) is int` 强类型校验
- **位置**：`tools/gen_frontend_data.py` L798–812（对比 L799、L805）、L1115–1116。
- **代码事实**：`dueTimestamp`（L799）与 `status`（L805）均用 `type(...) is int` 校验，但 `fundedAt` 与 `challengeDeadline` 只在 `int(invoice[field]) != 0` 时才进 `format_hkt()`；链上值为 0 的发票（如 D2/D3/D6）跳过该分支，且 Python 中 `int(False) == 0`、`int(0.5) == 0` 均能通过 `--verify-rpc` L1115–1116 的 `==` 比对。复审员已核对原文属实。
- **影响**：仅当 `verified-facts.json` 被手工篡改为非 int 类型（如 `false` / `0.5`）时放行；冻结文件实际均为整数，无当前影响；`0.5` 时前端会把 `fundedAtHKT` 渲染为 `undefined`（`index.html` L296–297，`Number(0.5) !== 0`）。Note 级，非阻断。
- **修复建议**：在 `build_data()` 发票循环内补充 `require(type(invoice[field]) is int and invoice[field] >= 0, ...)`。

### Note-B：`cli.ts` / `demo.ts` 在 `payInvoice` 成功且 `logDecision` 等回执失败时，`resolvePendingPayment` 未填入 `logRecord`
- **位置**：`agent/src/cli.ts` L180–182、`agent/src/demo.ts` L381–384；`ledger.ts` L227–245 的 `resolvePendingPayment()` 定义了可选第 3 参 `logRecord?: TransactionRecord`。
- **代码事实**：两处调用均传 `undefined`。复审员已核对原文属实。
- **影响**：无 hash 丢失风险——该 pending `logDecision` 记录同时保存在 `pending-<invoiceId>-logDecision.json` 与 `decisions.json` 中，仅 `pending-<invoiceId>.json` 未重复冗余挂载 `logRecord`。Note 级，非阻断。
- **修复建议**：若需单文件自包含，可传入 `transactions.find((tx) => tx.action === 'logDecision')`。

## 5. 剩余问题清单与 P4 指引

### 非阻断（Note，可修可不修，不阻塞 P4）

| 编号 | 问题 | 说明 |
|---|---|---|
| Note-3（未修） | `--verify-rpc` 未覆盖的链上只读核对项 | 仍缺：`eth_getBalance` 核对 `finalBalances`、部署/faucet 交易回执、`roles.payer` 与 `escrow.payer()`、事件 `topics[1]`（agentSigner）、`DecisionLogged.data` 的 outcome。`outcome` 仍通过 `topics[2]` 的 `decisionHash` 间接承诺绑定。按 kimi-fix-r5.txt 口径留档，不阻塞。 |
| Note-A（新增） | `fundedAt`/`challengeDeadline` 缺少 `type(...) is int` 强类型校验 | 见 §4。冻结文件实际均为整数，无当前影响；一行业可修。 |
| Note-B（新增） | `resolvePendingPayment(..., 'failed')` 未传 `logRecord` | 见 §4。hash 已在另两处保存，无丢失风险；一行可修。 |

### 运营提示（非代码问题）

- deployer（payer）HSK 余约 0.003 HSK：P4 前如需再跑完整 demo，先在 2026-11-28 03:20 HKT 后领水龙头补领；测试网 HSK 无价值，不影响提交本身。

### 流程

**PASS，进 P4**：冻结提交材料（公开仓库新建＋推送、演示视频、DoraHacks 提交），冻结目标 12-02，提交截止 12-03 12:00 HKT。Note-A/Note-B 如顺手修，需重跑对应单测验证，不必再开一轮完整复审（改动面仅限两行以内的校验/传参，且不涉及资金路径）；若改动超出该范围，重新评估。

## 6. agy 额度（收尾读数，2026-11-27 约 11:52 HKT）

| 组 | Weekly 剩余 | Weekly 重置（HKT） | Five Hour 剩余 | Five Hour 重置（HKT） |
|---|---|---|---|---|
| Gemini Models | 81.9% | 2026-12-04 01:57 | 71.7% | 2026-11-27 11:57 |
| Claude and GPT models | 97.5% | 2026-12-02 18:21 | 100% | 2026-11-27 16:49 |

注：审计前读数（11:35）Gemini 每周 85.9%、5 小时 85.3%；本次 R5 大提示词审计＋链上实测消耗每周约 4 个百分点、5 小时约 13.6 个百分点，5 小时桶 11:57 重置。

---

## 附录：Gemini 原始输出全文

以下为 `~/workspace/agent-earn/hsk-audit-tmp/hsk_audit_r5_gemini_raw.md` 原文（19,936 字节，未改动）：

正在等待后台运行的 `forge test`（独立副本）与 R5-4 RPC 篡改验证完成，随后继续执行 R5-1、R5-2、R5-3 及完整 Demo 实测。
`forge test` 已完成（49 passed / 0 failed），正在等待 R5-4 RPC 篡改验证完成，随后立即开展链上实测（R5-1、R5-2、R5-3 及 Demo S1–S6）。
R5-4 篡改 `fundedAt` 与 `challengeDeadline` 均已验证成功拦截（exit 1 且点名对应字段），正在等待恢复原文件后的 `--verify-rpc` 复测完成。
正在运行链上实测第 1 阶段（R5-2 只读预演、R5-1 CLI FI 修复验证与 R4 基线对照、R5-3 回执等待失败、session 撤销及 outcome 7 回归），等待任务完成通知后继续完整 Demo 复测。
R5-3 模拟边界测试已通过（revert 回执不写 pending 文件且保留 `submittedTxHash`；`payInvoice` 成功后 `logDecision` 等回执失败时两份 pending 文件共存不互相覆盖）。正在等待 `/tmp/hsk-audit-r5-demo` 副本上的完整 Demo S1–S6 复测完成。
## 1. 裁决

**PASS**

---

## 2. R5 清单逐项核验表

| # | R5 项 | 结论 | 代码证据（文件:行） | 独立实测证据（全部在 `/tmp/hsk-audit-r5-*` 副本上完成） |
|---|---|---|---|---|
| 1 | **R5-1** `cli.ts` L190 护栏补齐 `logDecisionOnly` 非抛错失败分支 | **已修复** | [cli.ts#L190-L202](file:///home/hatch/workspace/agent-earn/hsk/agent/src/cli.ts#L190-L202) 已改为 `if (execute && (hasExecutionFailure \|\| logStatus === 'failed') && transactions.length === 0)`，在 `appendDecision`（L217）与 `writeDecisionFile`（L224）之前触发；零交易时仅 `printRecoveryContext`＋打印 `决策详情` 并抛错退出。outcome 7（`REJECTED_SESSION_INVALID`）走 `executeDecision` 返回 `{ txs: [], logStatus: 'skipped' }`（[relayer.ts#L555-L557](file:///home/hatch/workspace/agent-earn/hsk/agent/src/relayer.ts#L555-L557)），不被 `logStatus === 'failed'` 误拦；`demo.ts` R4-1 双重护栏仍在（[demo.ts#L363-L372](file:///home/hatch/workspace/agent-earn/hsk/agent/src/demo.ts#L363-L372)、[demo.ts#L400-L415](file:///home/hatch/workspace/agent-earn/hsk/agent/src/demo.ts#L400-L415)）；`cli.ts` 其余路径均无零交易非 outcome 7 写盘漏洞。 | ① **R5 修复后实测**（`/tmp/hsk-audit-r5-clifi`，新建 session + 拒付发票 `0x4304e411…`，注入 `HSK_TEST_LOG_FAIL=1`）：`./node_modules/.bin/tsx src/cli.ts decide fi-invoice.json --execute` 返回 **exit 1**，stderr 含 `logDecision 失败：injected logDecision failure` 与 `决策详情：{...}`；`decisions.json` 条数 **6 → 6**（未增加），`agent/ledger/` 新增文件数 **0**。<br>② **R4 基线对照**（`/tmp/hsk-audit-r5-clifi-base`，同一发票与注入）：返回 **exit 1**，但 `decisions.json` **6 → 7**，新增 `{ "outcome": 1, "txs": [], "logStatus": "failed" }` 脏记录与 1 个决策单文件，证实注入有效且 R5 护栏已真正闭合。<br>③ **outcome 7 回归**（revoke session 后在 `/tmp/hsk-audit-r5-clifi` 跑同一拒付发票 `--execute`）：**exit 0**，`decisions.json` **6 → 7**，写入 `{ "outcome": 7, "txs": [], "logStatus": "skipped" }`。 |
| 2 | **R5-2** `cli.ts` 只读预演不写台账 | **已修复** | [cli.ts#L214-L234](file:///home/hatch/workspace/agent-earn/hsk/agent/src/cli.ts#L214-L234)：`decisionFile` 初始化为 `undefined`，`appendDecision()` 与 `writeDecisionFile()` 均被包裹在 `if (execute)` 内（L215–230）；`!execute` 时跳过执行与落盘，仅在 L234 向标准输出打印决策 JSON。`relayer.decide()`（[relayer.ts#L357-L470](file:///home/hatch/workspace/agent-earn/hsk/agent/src/relayer.ts#L357-L470)）与 `printStatus()` 均为纯只读 RPC 调用，无任何写盘动作。 | 在 `/tmp/hsk-audit-r5-clifi`（不传 `--execute`、且环境不注入任何私钥）运行 `./node_modules/.bin/tsx src/cli.ts decide fi-invoice.json`：**exit 0**，stdout 输出完整决策 JSON（`outcome: 1`、`logStatus: "skipped"`、无 `decisionFile` 键），`decisions.json` 条数 **6 → 6**，`agent/ledger/` 无新增文件。 |
| 3 | **R5-3** `relayer.ts` 等回执失败保留 tx hash 与 pending 持久化 | **已修复** | ① [relayer.ts#L486-L507](file:///home/hatch/workspace/agent-earn/hsk/agent/src/relayer.ts#L486-L507)：`waitForTransactionReceipt` 抛错时立即 `console.error` 打印 `<action> 交易已广播，等待回执失败：<hash>`，将 `submittedTxHash`、`submittedTxAction`、`partialTxs: [{ action, hash, explorerUrl, status: 'pending', blockNumber: null }]` 附在异常上并调用 `recordPendingTransaction()`。<br>② [ledger.ts#L206-L225](file:///home/hatch/workspace/agent-earn/hsk/agent/src/ledger.ts#L206-L225)：`recordPendingTransaction()` 通过 `resolveLedgerFile(\`pending-${decision.invoiceId}-${action}.json\`)` 与 `recordPendingPayment()` 的 `pending-${invoiceId}.json`（L150）分文件存放，复用 `atomicWriteJson()` 原子写盘。<br>③ [relayer.ts#L597-L605](file:///home/hatch/workspace/agent-earn/hsk/agent/src/relayer.ts#L597-L605) 与 [L619-L627](file:///home/hatch/workspace/agent-earn/hsk/agent/src/relayer.ts#L619-L627) 通过 `pendingTransactionFromError()` 将 pending 记录并入返回 `txs`。<br>④ [relayer.ts#L508-L514](file:///home/hatch/workspace/agent-earn/hsk/agent/src/relayer.ts#L508-L514)：`receipt.status !== 'success'` 时仅附 `submittedTxHash`/`submittedTxAction`，不写 pending 文件。 | ① **链上 FI (`logDecisionOnly`)**（`/tmp/hsk-audit-r5-r53`，`HSK_TEST_RECEIPT_FAIL=logDecision`）：**exit 1**，stderr 打印 `logDecision 交易已广播，等待回执失败：0xb25b01ef…`，生成 `pending-0x4304…-logDecision.json`（含 `status: "pending"` 与该 hash），台账 `6 → 7`，末条 `txs` 含 `{ action: "logDecision", hash: "0xb25b01ef…", status: "pending", blockNumber: null }`。<br>② **链上 FI (`payInvoice`)**（`/tmp/hsk-audit-r5-r53`，新发票 `0x409a276a…`，`HSK_TEST_RECEIPT_FAIL=payInvoice`）：**exit 1**，stderr 打印 `payInvoice 交易已广播，等待回执失败：0xc63dad75…`，生成 `pending-0x409a…-payInvoice.json`，台账 `7 → 8`，末条 `txs` 含 `payInvoice` pending 记录。<br>③ **生成器 fail-closed 实测**（`/tmp/hsk-audit-r5-tamper-pending`，6 条台账中向第 2 条注入 `status: "pending", blockNumber: null` 交易）：`python3 tools/gen_frontend_data.py` 返回 **exit 1**（`Missing decisions.json[1].txs[0].blockNumber`）。<br>④ **Mock 边界测试**（`/tmp/hsk-audit-r5-r53-mock`）：revert 回执仅设 `submittedTxHash` 且不写 pending 文件；`payInvoice` 成功＋`logDecision` 等回执失败时 `pending-<id>.json`（`logStatus: "failed"`）与 `pending-<id>-logDecision.json`（`status: "pending"`）共存不互相覆盖，返回 `txs` 含 `[payRecord, pendingLog]`。 |
| 4 | **R5-4** `--verify-rpc` 补查发票 `fundedAt` 与 `challengeDeadline` | **已修复** | 对照 [InvoiceEscrow.sol#L20-L28](file:///home/hatch/workspace/agent-earn/hsk/project/src/InvoiceEscrow.sol#L20-L28) struct 顺序 `(invoiceId, payee, amount, dueTimestamp, fundedAt, challengeDeadline, status)`，[gen_frontend_data.py#L1105-L1117](file:///home/hatch/workspace/agent-earn/hsk/tools/gen_frontend_data.py#L1105-L1117) 在发票循环内已补齐 `words[0]`（`invoiceId`，L1110）、`words[4]`（`fundedAt`，L1115）与 `words[5]`（`challengeDeadline`，L1116）精确比对。 | 在 `/tmp/hsk-audit-r5-gen` 实测篡改 `verified-facts.json`：<br>① 改 `invoices.D1.fundedAt`（`1795722760` → `1795722761`）：`--verify-rpc` 返回 **exit 1**（`RPC invoice D1 (...).fundedAt differs from facts.invoices`）；<br>② 改 `invoices.D1.challengeDeadline`（`1795981960` → `1795981961`）：**exit 1**（`RPC invoice D1 (...).challengeDeadline differs from facts.invoices`）；<br>③ 改回原值：`--verify-rpc` 恢复 **exit 0**。 |
| 5 | **R5-5** `build_data()` URL 锚定、跨源发票比对与 HKT 换算核对 | **已修复** | [gen_frontend_data.py#L37-L39](file:///home/hatch/workspace/agent-earn/hsk/tools/gen_frontend_data.py#L37-L39) 定义 `EXPECTED_RPC_URL`、`EXPECTED_EXPLORER_URL = "https://testnet-explorer.hskchain.net"`、`EXPECTED_FAUCET_URL = "https://faucet.hskchain.net/faucet"`，并在 L558–559、L583 做精确相等校验；L720–746 按 `invoiceId` 交叉比对 `facts["invoices"]` 与 `scenario["decision"]` 的 `payee`（大小写不敏感）、`amount`（`int`）、`dueTimestamp`（`int`）；L589–608（`demoFinishedAtHKT` 按 `%Y-%m-%d %H:%M:%S`）、L655–659（`expiryHKT` 按 `%Y-%m-%d %H:%M`）、L800–804（`dueHKT` 按 `%Y-%m-%d %H:%M`）均按 UTC+8 精确核对，`snapshotAtHKT`（L609）保留格式校验。 | 在 `/tmp/hsk-audit-r5-tamper5` 执行 9 项离线篡改实测，全部 **exit 1** 且点名被改字段：<br>① `chain.explorer` → `https://evil-explorer.example.com`（`chain.explorer does not match...`）；<br>② `chain.rpc` → `https://evil-rpc.example.com`（`chain.rpc does not match...`）；<br>③ `faucet.url` → `https://evil-faucet.example.com`（`faucet.url does not match...`）；<br>④ `invoices.D2.amount` → `"50000001"`（`Scenario S2 decision amount differs from facts.invoices`）；<br>⑤ `invoices.D2.payee` → attacker 地址（`Scenario S2 decision payee differs from facts.invoices`）；<br>⑥ `invoices.D2.dueTimestamp` +60s（同步改 `dueHKT` 绕过 HKT 检查）（`Scenario S2 decision dueTimestamp differs from facts.invoices`）；<br>⑦ `invoices.D1.dueHKT` 错 1 分钟（`invoices.D1.dueHKT does not match dueTimestamp in UTC+8`）；<br>⑧ `session.expiryHKT` 错 1 分钟（`session.expiryHKT does not match session.expiry in UTC+8`）；<br>⑨ `meta.demoFinishedAtHKT` 错 1 秒（`meta.demoFinishedAtHKT does not match meta.demoFinishedAtUTC in UTC+8`）。<br>改回原值后恢复 **exit 0**。 |

---

## 3. 回归基线结果

- **`tsc --noEmit`（`agent/`）**：**exit 0**，无编译错误。
- **`npm run build` / `agent/dist/`**：在 `/tmp/hsk-audit-r5-build/agent` 重跑 `npm run build`（`tsc`）**exit 0**；`diff -ru` 比对真实仓库 [agent/dist/](file:///home/hatch/workspace/agent-earn/hsk/agent/dist) 与副本新编译产物**逐字节完全一致**，且已核实 `dist/cli.js`、`dist/relayer.js`、`dist/ledger.js`、`dist/demo.js` 均包含 R5 改动符号（`logStatus === 'failed'`、`if (execute)`、`recordPendingTransaction`、`pendingTransactionFromError`、`submittedTxHash`、`resolveDemoRunFile`、`persistRecoveryDecision`）。[package.json](file:///home/hatch/workspace/agent-earn/hsk/agent/package.json#L8-L9) 的 `start`/`demo` 运行 `tsx src/*.ts`，`dist/` 亦同步最新。
- **`forge test`（`/tmp/hsk-audit-r5-forge/project`）**：**49 passed / 0 failed / 0 skipped**（`PolicyPayTest` 48 项含 256-run fuzz；`PolicyPayInvariantTest` 1 项 256 runs / 128,000 calls / 0 reverts，耗时 197.07s）。
- **生成器离线重跑（`/tmp/hsk-audit-r5-gen`）**：`python3 tools/gen_frontend_data.py` **exit 0**，生成的 `frontend/data.js` 除首行时间戳外与冻结版 [frontend/data.js](file:///home/hatch/workspace/agent-earn/hsk/frontend/data.js) **逐字节一致**。
- **`--verify-rpc`（`/tmp/hsk-audit-r5-gen`）**：**exit 0**，在快照区块 `36268082`（`0x2296832`）核验全部 17 笔交易收据与事件及终态通过。
- **`--verify-latest`（`/tmp/hsk-audit-r5-gen`）**：**exit 1**（`RPC vault tUSDP balance differs from finalBalances.vaultTUSDP`），属预期余额漂移行为。
- **合约与冻结输入完整性**：
  - [PolicyVault.sol](file:///home/hatch/workspace/agent-earn/hsk/project/src/PolicyVault.sol) sha256：`f15299cb52575736e4af5f16c37efa185e7bb7d9c3d117c6ce0148a6ad376cd3`（一致）
  - [InvoiceEscrow.sol](file:///home/hatch/workspace/agent-earn/hsk/project/src/InvoiceEscrow.sol) sha256：`9be9b6616935379856fbe81041a5af2ee6c71312b6a37e6efbe5df5eeeb5237d`（一致）
  - [verified-facts.json](file:///home/hatch/workspace/agent-earn/hsk/frontend/verified-facts.json) sha256：`0bfa8bd7705272eb8746e63512c6f05df84575e0aa07166255c6078627511bb5`（未变）
  - [decisions.json](file:///home/hatch/workspace/agent-earn/hsk/agent/ledger/decisions.json) sha256：`3d48ed93310887d003ddb09863acc0a32ea0c894773cd7622df7f015ac5db681`（仍 6 条，outcomes `[0, 1, 3, 4, 0, 7]`）
  - [demo-run-2026-11-27.json](file:///home/hatch/workspace/agent-earn/hsk/agent/ledger/demo-run-2026-11-27.json) sha256：`1952f84aae5a70eb8d3f20bdd73fd80018e58b5e7de48038cc07cc4ee71a6cf1`（未变）
  - [data.js](file:///home/hatch/workspace/agent-earn/hsk/frontend/data.js) sha256：`93c4b889e469f5ed33fe292104f234be07005ef452f585062bb27ac34553dbca`（未变）
- **Demo S1–S6 完整重跑（`/tmp/hsk-audit-r5-demo`，新前缀 `hsk-aud5-demo-`，createInvoice 后加 12s 沉降）**：**exit 0**，status `completed`，6 场景 outcome 为 **`0 / 1 / 3 / 4 / 0 / 7`**，共 **17 笔交易**（setup `createSession` 1 笔 + 场景 16 笔），`decisions.json` 6 → 12（新增 6 条 `logStatus` 为 5 `logged` + 1 `skipped`），副本内无任何残留 `pending-*` 文件；`demo-run-2026-11-27.json` 在副本中原封不动，另生成 `demo-run-2026-11-27T03-44-38-265Z.json`。
- **链上收尾状态**：`tsx src/cli.ts status` 确认 `revoked: true`、`active: false`、`remainingCap: "0"`，测试网状态已恢复干净；最新实测余额 payer `0.003028 HSK`、agent `0.002808 HSK`。

---

## 4. 新发现列表

**0 High, 0 Medium, 0 Low**（以下仅列 2 项非阻断 Note 级细节，供后续按需参考）：

- **Note-A（`gen_frontend_data.py` `fundedAt` / `challengeDeadline` 缺少 `type(...) is int` 强类型校验）**
  - **位置**：[tools/gen_frontend_data.py#L798-L812](file:///home/hatch/workspace/agent-earn/hsk/tools/gen_frontend_data.py#L798-L812)、[tools/gen_frontend_data.py#L1115-L1116](file:///home/hatch/workspace/agent-earn/hsk/tools/gen_frontend_data.py#L1115-L1116)
  - **代码事实**：`dueTimestamp`（L799）与 `status`（L805）均用 `type(...) is int` 校验，但 `fundedAt` 与 `challengeDeadline` 仅做 `int(invoice[field])`。当值非 0 时 `format_hkt()`（L412）会经 `DECIMAL_RE` 拦下 `bool`/`float`，但当链上值为 `0`（如 D2/D3/D6）时，L810 `if int(invoice[field]) != 0:` 跳过 `format_hkt()`，且 Python 中 `int(False) == 0`、`int(0.5) == 0` 均能通过 `--verify-rpc` L1115–1116。
  - **失败路径**：在 `/tmp/hsk-audit-r5-tamper5` 与 `/tmp/hsk-audit-r5-gen` 实测将 `invoices.D2.fundedAt` 设为 `false` 或 `0.5`，离线生成与 `--verify-rpc` 均以 exit 0 放行；对于 `0.5`，[frontend/index.html#L296-L297](file:///home/hatch/workspace/agent-earn/hsk/frontend/index.html#L296-L297) 因 `Number(0.5) !== 0` 会将 `fundedAtHKT` 渲染为 `undefined`。（冻结 `verified-facts.json` 实际均为整数，无当前影响。）
  - **修复建议**：在 `build_data()` 发票循环内补充 `require(type(invoice[field]) is int and invoice[field] >= 0, ...)`。

- **Note-B（`cli.ts` / `demo.ts` 在 `payInvoice` 成功且 `logDecision` 等回执失败时，`resolvePendingPayment` 未填入 `logRecord`）**
  - **位置**：[agent/src/cli.ts#L180-L182](file:///home/hatch/workspace/agent-earn/hsk/agent/src/cli.ts#L180-L182)、[agent/src/demo.ts#L381-L384](file:///home/hatch/workspace/agent-earn/hsk/agent/src/demo.ts#L381-L384)
  - **代码事实**：`resolvePendingPayment()`（[ledger.ts#L227-L245](file:///home/hatch/workspace/agent-earn/hsk/agent/src/ledger.ts#L227-L245)）定义了可选第 3 参 `logRecord?: TransactionRecord`，但两处调用均传 `undefined`。
  - **影响**：无 hash 丢失风险——Mock Case B 实测已确认该 `pending` `logDecision` 记录同时保存在 `pending-<invoiceId>-logDecision.json` 与 `decisions.json` 中，仅 `pending-<invoiceId>.json` 未重复冗余挂载 `logRecord`。
  - **修复建议**：若需单文件自包含，可传入 `transactions.find((tx) => tx.action === 'logDecision')`。

---

## 5. Notes 核验

- **Note-1（已修复）**：[demo.ts#L495-L517](file:///home/hatch/workspace/agent-earn/hsk/agent/src/demo.ts#L495-L517) 正常路径已改为先调用 `persistRecoveryDecision()`（[L167-L188](file:///home/hatch/workspace/agent-earn/hsk/agent/src/demo.ts#L167-L188)，`appendDecision` 与 `writeDecisionFile` 各自独立 `try/catch` 隔离）和 `persist()`，成功后再调用 `resolvePendingPayment(invoice.invoiceId, 'logged')` 删除 `pending-<invoiceId>.json`；且仅在 `resolvePendingPayment` 失败时直接打印上下文并抛出（不再重复写台账）。完整 Demo 实测已验证 S1/S5 落盘后 pending 文件被正常清理。
- **Note-2（已修复）**：[demo.ts#L116-L136](file:///home/hatch/workspace/agent-earn/hsk/agent/src/demo.ts#L116-L136) 新增 `resolveDemoRunFile()`，默认在 `DEMO_RUN_FILE`（`demo-run-2026-11-27.json`）已存在时不覆写、按 UTC ISO 时间戳生成 `demo-run-<timestamp>.json`，仅显式传入 `--force-overwrite`（L205）才覆写；[demo.ts#L244-L256](file:///home/hatch/workspace/agent-earn/hsk/agent/src/demo.ts#L244-L256) `persist()` 改为临时文件（`flag: 'wx'`）+ `rename` 原子写入。完整 Demo 实测确认副本中冻结文件名 `demo-run-2026-11-27.json` 字节未变，另写入 `demo-run-2026-11-27T03-44-38-265Z.json`；生成器 [gen_frontend_data.py#L26](file:///home/hatch/workspace/agent-earn/hsk/tools/gen_frontend_data.py#L26) 仍固定读取 `demo-run-2026-11-27.json`。
- **Note-4（已修复）**：[relayer.ts#L290-L307](file:///home/hatch/workspace/agent-earn/hsk/agent/src/relayer.ts#L290-L307) `decodedErrorReason()` 在 `reason` 与 `decoded.args?.[0]` 均为空字符串时回退返回 `decoded.errorName`；[relayer.ts#L317-L318](file:///home/hatch/workspace/agent-earn/hsk/agent/src/relayer.ts#L317-L318) 对 `revert.raw` 同样使用 `/^0x[0-9a-fA-F]{8,}$/` 校验。在 `/tmp/hsk-audit-r5-note4` 编写运行 7 项离线解码单测全部通过：`Error("")` → `"Error"`、`Error("custom reason")` → `"custom reason"`、`Panic(0x11)` → `"Arithmetic operation resulted in underflow or overflow."`、`Panic(0)`（空 reason）→ `"0"`、`revert.raw === '0x'` 不阻断内层 `OwnableUnauthorizedAccount` 解码、`SessionIsRevoked` / `ERC20InsufficientBalance` 回归通过。
- **Note-3（按口径未修，非阻断）**：已逐行复核 [tools/gen_frontend_data.py#L993-L1118](file:///home/hatch/workspace/agent-earn/hsk/tools/gen_frontend_data.py#L993-L1118)，以下 5 项仍未覆盖：① 未调用 `eth_getBalance` 核对 `finalBalances.agentHSKWei` / `deployerHSKWei`；② 未查询 `deployTx` / `deployExtraTxs` / `faucet.tx` 链上回执；③ 未调用 `escrow.payer()` 核对 `roles.payer`；④ `createSession` / `revokeSession` 的 `expected_topics` 为 `()`（L1070），未核对 `topics[1]`（`agentSigner`）；⑤ `verify_receipt_event`（L993–1025）未解析 `DecisionLogged` 非索引 `data` 中的 `outcome`（`outcome` 仍通过 `topics[2]` 的 `decisionHash` 间接承诺绑定）。

---

## 6. 阻断项

无。

---

## 7. 严重度汇总表

| 严重度 | 数量 | 说明 |
|---|---:|---|
| High | 0 | 无 |
| Medium | 0 | 无 |
| Low | 0 | R4 遗留的 Low-1～Low-5（R5-1～R5-5）经实测已全部闭合，无新 Low |
| Note | 3 | Note-3（未修，`--verify-rpc` 余额/部署交易/额外 topic 与 data 覆盖）、Note-A（`fundedAt`/`challengeDeadline` 缺少 `type(...) is int` 强类型校验）、Note-B（`resolvePendingPayment(..., 'failed')` 未传 `logRecord`）；Note-1/2/4 已修 |

---

## 8. 最终裁决重申

**PASS** — R5-1～R5-5 均已在代码与独立实测（含链上故障注入与完整 Demo S1–S6 重跑）中确认真正闭合，Note-1/2/4 同步修复通过验证，合约与冻结证据完好无损，未发现新的 High/Medium 或阻断级 Low，允许进入 P4 冻结提交阶段。

