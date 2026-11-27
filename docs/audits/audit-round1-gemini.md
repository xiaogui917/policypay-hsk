> 已先通过本地笔记检索 `search_notes.py` 核对既往记录（共命中 8 条与 Aevum PolicyPay 立项和开发进度相关的条目，如 [2026-11-25.md](file:///home/hatch/memory/2026-11-25.md#L808-L845)，条目间无逻辑矛盾，均仅记录排期与环境背景，未含待定审计口径）。以下审计全程未联网，仅基于代码与离线本地构建/测试结果给出结论。

---

## 0) 已知背景核实结论

| 背景陈述 | 核实结果 | 实测依据与差距 |
|---|---|---|
| `forge build` 通过（仅 `reentrancy-events` x4、`reentrancy-no-eth` x1、`missing-zero-check` x1、`block-timestamp` x9） | **部分成立（数量有遗漏）** | 离线运行 `forge build --offline` 与 `check-shanghai.mjs` 通过（10 个 bytecode blob 均无 Cancun 指令）。实际共 **21 条** lint 警告，除上述 15 条外，还漏报了 **`require-revert-in-loop` x1**（[PolicyVault.sol#L97](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L97)）、`unsafe-typecast` x1（[Checkout.sol#L99](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/Checkout.sol#L99)）以及测试文件中的 `environment-read-across-mutation` x5。 |
| `forge test` 非 fork 50 通过、fork 3 通过（含重入、重放、fuzz、invariant） | **非 fork 成立；fork 未覆盖本合约** | 离线运行 `forge test --offline --no-match-path 'test/fork/*'` 通过 **50** 项（[Checkout.t.sol](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/test/Checkout.t.sol) 11 项、[PolicyPayTest](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/test/PolicyPay.t.sol#L28) 38 项、[PolicyPayInvariantTest](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/test/PolicyPay.t.sol#L804) 1 项含 3 条 invariant / 256 runs / 128,000 calls / 0 reverts）。因未联网未执行 `test-fork`，但检查 [AevumFork.t.sol](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/test/fork/AevumFork.t.sol#L20-L74) 可见：这 3 个 fork 测试**全部只测了 `Checkout.sol`**，**没有对 `PolicyVault`、`InvoiceEscrow` 或 `tUSD8` 的 EIP-2612 `permit` 做任何 fork 测试**；此外 `PolicyPayInvariantTest` 的 handler 仅跑合法路径，未模拟恶意 `payee` 抢跑场景。 |
| fork 部署 gas 合计 2,073,146（约 0.00249 tQDAY `<0.01`） | **成立（基于本地 fork 记录）** | [run-latest.json](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/broadcast/DeployPolicyPay.s.sol/440050/run-latest.json#L75-L171) 显示链 `440050` 上三笔交易 `gasUsed` 分别为 `1,129,649` + `859,044` + `84,453` = **2,073,146**，按 `effectiveGasPrice = 1,200,000,008` wei 计算约 **0.002488 tQDAY**（仅部署与授权 3 笔交易，不含业务交易与真网 `44005` 验证）。 |
| `PolicyVault` 用 `forceApprove` 给 `escrow` 无限授权，`escrow.fundInvoice` 从 vault 拉款 | **成立** | [PolicyVault.sol#L128](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L128) 与 [InvoiceEscrow.sol#L99](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/InvoiceEscrow.sol#L99)。 |
| `refundAfterTimeout` 要求同时超过 `dueTimestamp` 与 `challengeDeadline` | **成立** | [InvoiceEscrow.sol#L141-L142](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/InvoiceEscrow.sol#L141-L142) 要求 `block.timestamp > invoice.dueTimestamp` 且 `block.timestamp >= invoice.challengeDeadline`。 |

---

## 1) 高 / 中危漏洞清单（含 PoC 思路与修复建议）

### [High-1] `refundAfterTimeout` 被 `releaseAfterChallenge` 逻辑覆盖，恶意 `payee` 可抢先提走已超时未确认的托管资金
- **位置**：[InvoiceEscrow.sol#L110-L115](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/InvoiceEscrow.sol#L110-L115)、[InvoiceEscrow.sol#L138-L144](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/InvoiceEscrow.sol#L138-L144)
- **原因**：
  - `releaseAfterChallenge` 在 `status == Funded && block.timestamp >= challengeDeadline` 时允许**任何人**（含恶意 `payee`）把钱放行给 `payee`。
  - `refundAfterTimeout` 在 `status == Funded && block.timestamp > dueTimestamp && block.timestamp >= challengeDeadline` 时才允许退款给 `vault`。
  - 数学上，**只要满足 `refundAfterTimeout` 的时间条件，就必定已经满足 `releaseAfterChallenge` 的时间条件**：
    - 当 `dueTimestamp >= challengeDeadline`（如常见配置 `due = T + 4 days`、`CHALLENGE_PERIOD = 3 days`）时，在 `[challengeDeadline, dueTimestamp]` 区间内，`refundAfterTimeout` 会因 `NotDue` 回滚，而恶意 `payee` 已可直接调用 `releaseAfterChallenge` 卷款；
    - 当 `dueTimestamp < challengeDeadline`（如 `due = T + 2 days` 或临近 `dueTimestamp` 才付款）时，即使过了 `dueTimestamp`，`refundAfterTimeout` 仍因 `ChallengeNotEnded` 回滚直到 `challengeDeadline`，而在 `challengeDeadline` 到达的同一区块双方条件同时成立，恶意 `payee` 可在 mempool 抢跑 `releaseAfterChallenge` 截胡资金。
- **PoC 思路**：
  1. `payer` 创建发票（`amount = 40e6`, `dueTimestamp = T + 4 days`），`agent` 于 `T` 时刻付款，`challengeDeadline = T + 3 days`。
  2. 恶意 `payee` 拒不履约，若 `payer` 未在 3 天内人工发现并调用 `raiseDispute`：
  3. 到 `T + 3 days` 时，任何想调用 `refundAfterTimeout` 的人都因 `NotDue` 失败；恶意 `payee` 直接调用 `releaseAfterChallenge(invoiceId)`，40 tUSD8 被直接转入 `payee`。即使改设为 `dueTimestamp = T + 2 days`，`payee` 在 `T + 3 days` 用更高 gas price 抢跑 `refundAfterTimeout` 即可令退款 `WrongState` 失败并提走全部资金。
- **修复建议**：
  明确区分两种设计意图，建议采用：
  1. **`dueTimestamp` 作为交付/退款截止时间**：`fundInvoice` 禁止在 `block.timestamp > invoice.dueTimestamp` 后注资；`releaseAfterChallenge` 必须增加 `if (block.timestamp > invoice.dueTimestamp) revert ...`（即超时后严禁自动放款给 `payee`）；且 `refundAfterTimeout` 只需 `block.timestamp > invoice.dueTimestamp`（或要求创建/注资时 `dueTimestamp >= fundedAt + CHALLENGE_PERIOD`），保证超期后只能退款、不能放款。
  2. 若设计本意是 `challengeDeadline` 后无争议即自动放款，那么应明确不存在 `refundAfterTimeout`，或在 `dueTimestamp` 前仅允许 `payer` 发起争议拦截。

---

### [High-2] `PolicyVault` 缺失提现/救援函数，退回资金与闲置/超额资金可被永久锁死
- **位置**：[PolicyVault.sol](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L25-L199)（整份合约无 `withdraw` / `sweep` / `rescue` 函数）；关联 [InvoiceEscrow._refund](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/InvoiceEscrow.sol#L157-L161) 与 [PolicyVault.approveEscrow](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L124-L130)
- **原因**：
  - 资金可通过 `fundWithPermit`、`fundWithAuthorization`、直接转入，以及 `InvoiceEscrow.refundAfterTimeout` / `resolveDispute(..., false)` 退回到 `PolicyVault`。
  - 但 `PolicyVault` **没有任何将代币转回 `owner` 的提现接口**，唯一的出金路径只有 `payInvoice -> escrow.fundInvoice` 付给白名单收款人；且 `escrow` 一旦通过 `approveEscrow` 设置后即永久锁定（`EscrowAlreadySet`）。
  - 在 `agentSigner` 密钥泄露后 `owner` 调用 `revokeSession()`、会话自然过期、余额大于 `totalCap`、发票退款回流（且退款不会恢复 `spent` 额度）、或 `escrow` 尚未设置/绑错的情况下，资金均滞留 `PolicyVault` 无法直接取回；若 `escrow` 未设置或误转入其他代币更是 **100% 永久锁死**。即便已部署正常 `escrow`，`owner` 也必须伪造新 session、把自己加入 `payeeAllowed`、再通过假发票 `createInvoice -> payInvoice -> confirmDelivery` 才能曲折套出余额（还会覆盖原审计状态与策略记录）。
- **PoC 思路**：
  1. `payer` 向 `PolicyVault` 充入 `100e6` tUSD8，开启 `totalCap = 80e6` 的 session。
  2. `agent` 支付 `40e6` 后，因发生争议 `payer` 调用 `resolveDispute(id, false)` 退款至 `vault`，随后发现 `agentSigner` 泄露并调用 `vault.revokeSession()`。
  3. 此时 `vault` 内有 `100e6` tUSD8，但 `PolicyVault` 无任何接口能由 `owner` 直接提现至 `payer`。若发生在 `approveEscrow` 调用前或错误绑定了 `escrow`，这 `100e6` 彻底无法取出。
- **修复建议**：
  - 在 `PolicyVault` 添加仅限 `onlyOwner` 调用的 `withdraw(address to, uint256 amount)`（可加 `nonReentrant`），将 `PolicyVault` 中的闲置/退款代币转出（已进入托管的款项在 `InvoiceEscrow` 地址内，不受 vault 提现影响）；建议同时提供 `rescueERC20` 防止误转非 `tUSD8` 代币锁死。

---

### [Medium-1] `InvoiceEscrow` 缺少取消未付款发票接口且 `fundInvoice` 未校验 `dueTimestamp`，泄露的 `agentSigner` 可强行支付已过期/作废的历史发票
- **位置**：[InvoiceEscrow.sol#L67-L101](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/InvoiceEscrow.sol#L67-L101)
- **原因**：
  - `payer` 通过 `createInvoice` 创建 `Open` 发票时检查了 `dueTimestamp > block.timestamp`，但之后**没有任何 `cancelInvoice` 函数**可供 `payer` 作废未付款发票。
  - 更关键的是，`fundInvoice` **没有校验 `block.timestamp <= invoice.dueTimestamp`**。
  - 在 `agentSigner` 密钥泄露的威胁模型下，只要此前存在未支付或已超过 `dueTimestamp` 的 `Open` 发票（且 `payee` 仍在当前 session 白名单中），攻击者可直接调用 `vault.payInvoice(...)` 强制激活这些过期/废弃发票，重设 `challengeDeadline = block.timestamp + 3 days` 锁定资金 3 天（期间 `refundAfterTimeout` 必然 revert `ChallengeNotEnded`）；若 `payer` 未在 3 天内人工发起 `raiseDispute`，结合 High-1，恶意 `payee` 可在 3 天后直接领走资金。
- **PoC 思路**：
  1. `payer` 在 `t = 0` 创建发票 `invOld`（`payee = P`, `amount = 40e6`, `dueTimestamp = 1 days`），后因故未支付（且无函数可取消）。
  2. `t = 10 days` 时 `session` 仍未过期（如 30 天有效期），`P` 仍在白名单，此时 `agentSigner` 私钥泄露。
  3. 攻击者调用 `vault.payInvoice(escrow, invOld, P, 40e6)`，成功从 `vault` 扣款 `40e6` 锁入 `escrow`，`challengeDeadline` 被设为 `13 days`；`payer` 若未在 `13 days` 前人工 `raiseDispute`，`P` 即可凭 `releaseAfterChallenge` 提走 `40e6`。
- **修复建议**：
  1. 在 `InvoiceEscrow` 新增 `cancelInvoice(bytes32 invoiceId)`（仅 `payer` 可调、仅限 `Status.Open`，置为新终态 `Cancelled` 或 `Refunded`）；
  2. 在 `fundInvoice` 校验 `if (block.timestamp > invoice.dueTimestamp) revert InvoiceExpired();`。

---

### [Medium-2] `PolicyVault.fundWithPermit` 存在 EIP-2612 Permit 抢跑 DoS 风险，且缺少普通 `fund` 回退通道
- **位置**：[PolicyVault.sol#L132-L137](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L132-L137)
- **原因**：
  - `fundWithPermit` 直接调用 `IERC20Permit(token).permit(msg.sender, address(this), amount, deadline, v, r, s)` 后再 `safeTransferFrom`。
  - 任何观察 mempool 的攻击者都可以复制签名参数抢先直接调用 `tUSD8.permit(...)` 使该签名与 `nonce` 提前消耗；随后用户的 `fundWithPermit` 交易必然因签名失效而回滚。
  - 同时 `PolicyVault` 没有不带 `permit` 的普通 `fund(uint256 amount)` 方法，用户被抢跑后连已生效的 `allowance` 都无法通过调用 vault 完成记账充值（只能重签或直接 `transfer` 丢失 `Funded` 事件）；此外 `owner` 写死 `msg.sender` 也使 relayer 无法代发 `fundWithPermit`。
- **PoC 思路**：
  1. `payer` 广播 `vault.fundWithPermit(100e6, deadline, v, r, s)`。
  2. 攻击者截获参数，以更高 gas price 抢先执行 `tUSD8.permit(payer, vault, 100e6, deadline, v, r, s)`，消耗掉 `payer` 在 `tUSD8` 的当前 `nonce`。
  3. 原 `fundWithPermit` 交易执行到 `IERC20Permit.permit` 时 revert。
- **修复建议**：
  - 仅在 `allowance(msg.sender, address(this)) < amount` 时调用 `permit`，并用 `try ... catch {}` 包裹 `permit` 调用，由紧随其后的 `safeTransferFrom(msg.sender, address(this), amount)` 兜底验证额度是否充足；同时增加普通 `fund(uint256 amount)`（先 `approve` 后充值）。

---

### 补充低危 / 设计缺陷（不构成高/中危但影响安全防御深度与可用性）
1. **单次永久无限授权不可撤销**（[PolicyVault.sol#L124-L130](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L124-L130)）：虽然当前 `InvoiceEscrow.fundInvoice` 严格检查 `msg.sender == vault`，因此 `escrow` 不会主动滥用 `type(uint256).max` 授权；但 `EscrowAlreadySet` 使 `PolicyVault` 与有缺陷的 `escrow` 终身绑定且无法降权。建议按需授权 `forceApprove(escrow_, amount)`（或在无活跃托管约束时允许替换）。
2. **`remainingCap()` 在已撤销或已过期会话后仍返回非零余额**（[PolicyVault.sol#L186-L188](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L186-L188)）：`revoked == true`、`active == false` 或 `block.timestamp > expiry` 时应返回 `0`，避免链下 Agent/UI 误判。
3. **会话自然过期后不能直接 `createSession`**（[PolicyVault.sol#L88](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L88)）：过期后 `_session.active` 仍为 `true`，`owner` 必须先调 `revokeSession()`（并误发 `SessionRevoked` 事件）才能重开新会话。
4. **所有权模型不对称风险**：`PolicyVault` 使用单步 `Ownable`（未禁用 `renounceOwnership`），而 `InvoiceEscrow.payer` 为 `immutable`；一旦调用 `transferOwnership`，双方管理地址将分裂。

> 注：在核心防线（`agentSigner` 密钥泄露后的 `perTxCap`、`totalCap`、`payeeAllowed`、`expiry`、`revokeSession` 拦截，以及 `fundWithAuthorization` 的 EIP-3009 防重放和 `payInvoice` / `_release` / `_refund` 的防重入上）当前代码未发现可绕过的资金直接盗取漏洞。

---

## 2) 上述 lint 警告里哪些是真问题

1. **`reentrancy-events` x4**：
   - **分布**：[MockUSD8.sol#L98](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/mocks/MockUSD8.sol#L98)、[PolicyVault.sol#L136](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L136) (`fundWithPermit`)、[PolicyVault.sol#L154](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L154) (`fundWithAuthorization`)、[PolicyVault.sol#L172](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L172) (`payInvoice`)。
   - **结论**：**对当前无回调的 USDC 风格 `tUSD8` 均不构成真实资金漏洞；但 `PolicyVault.sol:136, 154` 属于轻微真实缺陷（Low / 代码隐患）**，因为这两个函数没有 `nonReentrant`，若对接带回调钩子的代币，重入会导致 `Funded` 事件日志与内部事件乱序；而 `PolicyVault.sol:172`（有 `nonReentrant` 且目标为固定 `escrow`）与 `MockUSD8.sol:98`（测试 Mock）为**误报/无害**。（附：其实 `InvoiceEscrow.sol` 也有同类外部调用后 emit 事件的写法，如 `resolveDispute` 先转账发 `InvoiceReleased` 再发 `DisputeResolved`，建议一并规范。）
2. **`reentrancy-no-eth` x1**：
   - **分布**：[PolicyVault.sol#L171](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L171)。
   - **结论**：**误报**。`payInvoice` 已加 `nonReentrant` 且在外部调用前已执行 `current.spent += amount`；工具之所以报 `before _status is updated`，是因为 `ReentrancyGuard` 的 `_nonReentrantAfter()` 会在函数末尾把 `_status` 复位为 `NOT_ENTERED`。
3. **`missing-zero-check` x1**：
   - **分布**：[MockPolicyUSD8.sol#L36](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/mocks/MockPolicyUSD8.sol#L36) (`setTransferCallbackTarget`)。
   - **结论**：**误报 / 仅存在于测试 Mock**。生产合约 `PolicyVault.sol` 与 `InvoiceEscrow.sol` 中并不存在 `missing-zero-check`；而测试 Mock 刻意允许传 `address(0)` 来关闭重入回调（见 [PolicyPay.t.sol#L574](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/test/PolicyPay.t.sol#L574)）。
4. **`block-timestamp` x9**：
   - **分布**：[MockUSD8.sol#L91-L92](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/mocks/MockUSD8.sol#L91-L92) (2)、[MockPolicyUSD8.sol#L26](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/mocks/MockPolicyUSD8.sol#L26) (1)、[InvoiceEscrow.sol#L72, L113, L141, L142](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/InvoiceEscrow.sol#L72) (4)、[PolicyVault.sol#L87, L197](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L87) (2)。
   - **结论**：**从验证者微调时间戳的角度看均属误报**（策略过期、发票到期与 3 天争议期均为长周期逻辑，对出块几秒的偏移不敏感）。**但需特别提示**：[InvoiceEscrow.sol#L113](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/InvoiceEscrow.sol#L113) 与 [#L141-L142](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/InvoiceEscrow.sol#L141-L142) 的业务条件冲突正是前文 **High-1** 的根因。
5. **额外漏报的 `require-revert-in-loop` x1**：
   - **分布**：[PolicyVault.sol#L97](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/src/PolicyVault.sol#L97)。
   - **结论**：**误报**。`createSession` 为 `onlyOwner` 可信输入，发现白名单含零地址必须整笔回滚，不应跳过。

---

## 3) 是否同意“可提交”：`FAIL`

不同意按当前版本直接提交（**结论：FAIL**）。存在 2 个高危业务/资金安全问题与 2 个中危问题，且真实 `tUSD8` 上对 `PolicyVault` / `InvoiceEscrow` 的 fork 端到端验证尚未补齐。

### 必须修复清单（Blocker）
1. **[High-1] 修复 `InvoiceEscrow` 超时退款与挑战放款的竞态冲突**：
   - 在 `releaseAfterChallenge` 禁止超时后放款（如校验 `block.timestamp <= invoice.dueTimestamp`），或在设计上消除与 `refundAfterTimeout` 的重叠窗口；保证一旦超过 `dueTimestamp` 未确认交付，资金只能被退回 `vault` 而不能被恶意 `payee` 抢跑领走。
2. **[High-2] 为 `PolicyVault` 增加安全的资金提取与应急救援机制**：
   - 增加 `onlyOwner` 的 `withdraw(address to, uint256 amount)`（及可选的误转非目标代币救援 `rescueERC20`），确保退款回流或会话撤销/过期后的余额可随时取回，不被锁死。
3. **[Medium-1] 修复过期/废弃 `Open` 发票管理缺陷**：
   - 在 `InvoiceEscrow.fundInvoice` 强制校验 `block.timestamp <= invoice.dueTimestamp`；
   - 在 `InvoiceEscrow` 新增 `onlyPayer` 的 `cancelInvoice(bytes32 invoiceId)`（仅 `Open` 状态可取消），防止泄露的 `agentSigner` 激活早已失效的历史发票。
4. **[Medium-2] 修复 `PolicyVault.fundWithPermit` 抢跑 DoS**：
   - 在 `fundWithPermit` 中采用 `allowance < amount` 判断并 `try/catch` 包裹 `permit`，同时建议补充普通 `fund(uint256 amount)`。
5. **[Test / Verification] 补齐测试覆盖后重跑全套验证**：
   - 在 [AevumFork.t.sol](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/test/fork/AevumFork.t.sol) 增加针对真实 `tUSD8` 的 `PolicyVault.fundWithPermit`（验证真链 `tUSD8` 确支持 EIP-2612）、`fundWithAuthorization`、`payInvoice -> InvoiceEscrow` 全生命周期 fork 测试；
   - 在 [PolicyPay.t.sol](file:///home/hatch/workspace/agent-earn/aevum/project/contracts/test/PolicyPay.t.sol) 新增对抗性测试（恶意 `payee` 抢跑 `releaseAfterChallenge` vs `refundAfterTimeout`、过期发票拒付、`cancelInvoice`、`withdraw`、permit 抢跑恢复）。

### 建议同步改进项（非阻塞但强烈推荐）
- 给 `fundWithPermit` / `fundWithAuthorization` 增加 `nonReentrant` 消除 `reentrancy-events` 隐患；
- 修复 `remainingCap()` 在撤销/过期后返回 `0`；允许会话过期后直接调用 `createSession` 无需先调 `revokeSession`；
- 考虑 `PolicyVault` 使用 `Ownable2Step` 并禁用 `renounceOwnership`，以及将无限 `forceApprove` 改为按次精确授权。
