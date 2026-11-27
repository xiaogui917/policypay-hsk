## 复审结论：**PASS**

上一轮 **2 高危 + 2 中危**及 **4 项建议改进**均已在提交的两份合约代码中正确修复；对所有新增及改动模块做逐行排查后，**未发现新引入的高危（High）或中危（Medium）漏洞**（仅列出 3 项低危/运维注意项供部署与业务集成参考）。

> 注：本次按要求仅静态审计提问中贴出的 `PolicyVault.sol`（234 行）与 `InvoiceEscrow.sol`（174 行）源码本身，未联网、未重跑测试，仅对声称的测试与冒烟路径做了代码逻辑核对。

---

### 1) 上轮 4 个问题及建议改进逐项核对

| 编号 | 上轮问题 / 建议 | 复审状态 | 代码行级依据（按贴出代码从第 1 行计） |
| :--- | :--- | :--- | :--- |
| **High-1** | `releaseAfterChallenge` 与 `refundAfterTimeout` 竞态 | **已修复** | `InvoiceEscrow.sol` L125-126：`releaseAfterChallenge` 要求 `block.timestamp >= invoice.challengeDeadline` 且 `block.timestamp <= invoice.dueTimestamp`（超出则 revert `InvoiceExpired()`）；L154：`refundAfterTimeout` 改为仅要求 `block.timestamp > invoice.dueTimestamp`（`<=` 时 revert `NotDue()`）。两窗口严格互斥（`dueTimestamp` 当秒仅可放款、不可退款；`dueTimestamp + 1` 起仅可退款、不可放款），无任何时间点重叠。L106 亦在 `fundInvoice` 阻断超时入账；L89-95 `cancelInvoice` 限 `payer` 对 `Open` 状态置为 `Cancelled` 终态（L72 `payee != address(0)` 防止同 `invoiceId` 重建，各状态迁移函数均拒绝 `Cancelled`）。 |
| **High-2** | `PolicyVault` 资金锁死 | **已修复** | `PolicyVault.sol` L170-176 新增 `withdraw(to, amount)`（`onlyOwner nonReentrant`，校验非零地址/非零金额/余额充足后 `safeTransfer` 合约自身 `token`）；L178-184 新增 `rescueERC20(token_, to, amount)`（`onlyOwner nonReentrant`，通过 L181 `if (token_ == token) revert CannotRescueVaultToken()` 禁止与 `withdraw` 混用）。两个函数均**不读取 `_session` 状态**，无论会话未创建、已过期还是已撤销，owner 均可随时取回闲置资金；已进入 `InvoiceEscrow` 的资金可在未确认交付时通过 `refundAfterTimeout`（L151-156）或 `resolveDispute(..., false)`（L138-149）退回 `vault` 后由 owner 取出。 |
| **Medium-1** | 超期未付 / 无法取消 Open 发票 | **已修复** | `InvoiceEscrow.sol` L106 `fundInvoice` 增加 `if (block.timestamp > invoice.dueTimestamp) revert InvoiceExpired()`；L89-95 新增 `cancelInvoice`，限制 `msg.sender == payer` 且 `invoice.status == Status.Open`，置为 `Status.Cancelled` 后 L103 将拒绝后续 `fundInvoice`。 |
| **Medium-2** | 缺少普通入金、permit 抢跑 griefing 及重入保护 | **已修复** | `PolicyVault.sol` L137-141 新增普通 `fund(amount)`；L143-150 `fundWithPermit` 仅在 L145 `allowance(msg.sender, address(this)) < amount` 时调用 `permit` 并以 `try ... catch {}` 包裹，且 `permit` 的 owner 参数写死为 `msg.sender`（外部抢跑调用 `permit` 后额度已满足，后续跳过 `permit` 直接 `safeTransferFrom` 成功；若签名无效/过期导致额度仍不足，L148 `safeTransferFrom` 仍会回滚）；L137 `fund`、L143 `fundWithPermit`、L152-161 `fundWithAuthorization` 均已加 `nonReentrant`。 |
| **建议 1** | `remainingCap` 过期/撤销归零 | **已落实** | `PolicyVault.sol` L216-219：`revoked \|\| !active \|\| block.timestamp > expiry` 时返回 `0`，与 `_validateSession`（L229-233）口径一致，且因 `payInvoice` L196 保障 `spent <= totalCap`，L218 不会下溢。 |
| **建议 2** | 会话过期后可直接重建 | **已落实** | `PolicyVault.sol` L94：仅在 `_session.active && block.timestamp <= _session.expiry` 时 revert `SessionExists()`；过期或撤销后 owner 可直接调用 `createSession`，且 L96-99 会先清空旧 `_payees` 对应的 `payeeAllowed` 映射。 |
| **建议 3** | `Ownable2Step` 与禁用弃权 | **已落实** | `PolicyVault.sol` L26 继承 `Ownable2Step`，L78 `Ownable(msg.sender)`，L221-223 重写 `renounceOwnership()` 恒 revert `OwnershipRenounceDisabled()`，彻底避免误传零地址或永久弃权。 |
| **建议 4** | 取消无限授权、改为按次授权 | **已落实** | `PolicyVault.sol` L130-135 `approveEscrow` 仅记录 `escrow` 地址，不再授权；L200 `payInvoice` 每次按精确 `amount` 调用 `IERC20(token).forceApprove(escrow_, amount)`，随即 L201 → `InvoiceEscrow.sol` L111 `token.safeTransferFrom(vault, address(this), amount)` 全额划转，调用结束后剩余授权为 `0`。 |

**逻辑抽查说明**：声称的 6 笔冒烟链路（`createSession → fundWithPermit → createInvoice → logDecision → payInvoice → confirmDelivery`，终态 `Released`）与两份合约当前的权限、状态机、CEI 及 `forceApprove` 逻辑完全相符。

---

### 2) 新引入高/中危问题排查及低危提示

对新增/修改代码（`withdraw`、`rescueERC20`、`fund`、`fundWithPermit`、`fundWithAuthorization`、`cancelInvoice`、`Ownable2Step`、`forceApprove` 按次授权）的专项检查结果如下：

- **高危 / 中危新问题：无。**
  - `withdraw` / `rescueERC20` 仅作用于 `PolicyVault` 自身余额，无法动用已转入 `InvoiceEscrow` 托管中的资金；均采用 `SafeERC20` 且具 `nonReentrant`。
  - `fundWithPermit` / `fundWithAuthorization` 不修改 `PolicyVault` 内部预算账本，且均具 `nonReentrant`；`receiveWithAuthorization`（EIP-3009）校验 `to == msg.sender`（即 `address(this)`），无法被第三方在链上旁路抢跑消费。
  - `payInvoice` 与 `InvoiceEscrow` 所有出金函数（`fundInvoice` / `confirmDelivery` / `releaseAfterChallenge` / `resolveDispute` / `refundAfterTimeout`）均遵循 CEI（先更新 `spent` / `status`，再做外部转账）并叠加 `nonReentrant`。
  - `InvoiceEscrow` 的 `Disputed` 状态与 `Funded` 严格隔离，`refundAfterTimeout`（L153）不会打断正在争议中的发票。

- **低危 / 运维与业务注意项（Low / Informational，不阻塞 PASS）：**
  1. **`PolicyVault.owner()` 变更后与 `InvoiceEscrow.payer` 不同步（Low / 运维注意）**
     - `PolicyVault` 改用 `Ownable2Step` 后支持安全移交/轮换 `owner`，但 `InvoiceEscrow.payer` 仍为构造时不可变的 `immutable` 地址（`InvoiceEscrow.sol` L34, L67），且 `PolicyVault.approveEscrow` 仅允许绑定一次（`PolicyVault.sol` L132 `EscrowAlreadySet`）。
     - 若后续通过 `Ownable2Step` 将 `PolicyVault` 所有权从 A 移交至 B（例如密钥轮换），B 无法在原 `InvoiceEscrow` 上调用 `createInvoice` / `cancelInvoice` / `confirmDelivery` / `raiseDispute` / `resolveDispute`，且原 `payer`（A）仍保留对已托管发票调用 `confirmDelivery` / `resolveDispute` 的权限。建议：轮换 owner 时同步部署新一对合约并用 `withdraw` 迁移资金；或后续版本若需支持同实例轮换，可将 `payer` 改为读取可更新治理地址。
  2. **剩余有效期不足 `CHALLENGE_PERIOD`（3 天）时 `releaseAfterChallenge` 不可达（Low / 业务逻辑注意）**
     - `createInvoice`（`InvoiceEscrow.sol` L75）与 `fundInvoice`（L106）仅校验 `dueTimestamp > block.timestamp`（付款时允许压哨到 `block.timestamp == dueTimestamp`），未要求 `dueTimestamp >= fundedAt + CHALLENGE_PERIOD`（`CHALLENGE_PERIOD = 3 days`，L30）。
     - 若发票在距 `dueTimestamp` 不足 3 天时完成 `fundInvoice`，则 `challengeDeadline > dueTimestamp`，收款方将无法触发 `releaseAfterChallenge`（仅能依赖 `payer` 调用 `confirmDelivery`，超时后会被 `refundAfterTimeout` 退回），且退款不会回退 `PolicyVault` 中已累加的 `current.spent`（`PolicyVault.sol` L199）。若业务允许此类依赖人工确认交付的短周期发票，需在前端/Agent 侧提醒收款方检查 `dueTimestamp - block.timestamp >= 3 days`。
  3. **常规前提与部署校验（Informational）**
     - 入金与托管逻辑均假定 `token` 为无转账扣费（non-fee-on-transfer）且 `receiveWithAuthorization` 失败必 revert 的标准实现（符合已做 fork 验证的 `tUSD8`）。
     - `PolicyVault.approveEscrow`（`PolicyVault.sol` L130-135）未校验 `InvoiceEscrow(escrow_).vault() == address(this)` 与 `token` 一致性，由于仅能设置一次，部署脚本须严格核对传入地址。

---

### 3) 最终审计结论

- **结论：PASS**（高危：0，中危：0；上述 3 项为低危/运维与集成注意事项，无需阻塞本次上线）。
