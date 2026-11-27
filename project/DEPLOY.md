# HSK Chain Testnet — PolicyPay 部署记录（P0/P1）

> 状态（2026-11-27 03:24 HKT）：**测试网部署完成，测试网全流程冒烟 20 项全过**。见 §9。
> 以下只记实测值，不填推断值。本地 anvil 的地址/tx 只在本地链有效，不要当成测试网地址。

## 0. 链事实（2026-11-27 实测）

| 项 | 值 |
|---|---|
| 测试网 Chain ID | 133（`eth_chainId` 实测 `0x85`） |
| RPC | https://testnet.hsk.xyz（实测出块，高度约 0x2296247，gasPrice 约 1 gwei） |
| 浏览器 | https://testnet-explorer.hskchain.net |
| 主网 Chain ID | 177——**本次绝对不碰**，部署脚本只允许 133/31337 |

## 1. 部署 keypair（仅测试网）

- 地址：`0x4a29a76EC4D23E00A434451b651C18a21C54fD2D`
- 余额（实测）：水龙头到账 **0.1 HSK**（见 §2 纠正）；部署＋冒烟后剩余 **0.035066587486997891 HSK**（2026-11-27 03:26 HKT 实测，账目已逐笔对平：支出 0.0649334125130021＝注资 3×0.02＋gas 约 0.00493）
- 私钥存：`~/workspace/agent-earn/.secrets/hsk_test_keypair.json`（600），绝不打印、绝不进仓库。
- 生成方式：`cast wallet new --json`（Foundry 1.9.0）。

## 2. 卡点已解决：水龙头已领币（2026-11-27 03:20 HKT）

- 水龙头：`https://faucet.hsk.xyz` → 301 跳到 `https://faucet.hskchain.net/faucet`。
- 读站内 JS 核实：领币接口为 `POST https://faucet-api.hashkeychain.net/api/faucet/drip`，
  body 为 `{token: <reCAPTCHA v2 token>, address}`，无 token 直接报 `errorRecaptcha`。
  站内配置含 `VITE_RECAPTCHA_SITE_KEY_V2`。**须在浏览器里完成 reCAPTCHA v2 才能领币，curl 无法领。**
- 2026-11-27 03:20 HKT 浏览器端领币成功（大哥手动过了验证码），交易
  `0x3c67b1718245639fdf636d809645361d3b9e3782d71542459ef493915beed11b`，区块 36267088。
- **重要纠正：实际到账只有 0.1 HSK，不是 1 HSK。**页面按钮写 "Send me 1 HSK"，
  但链上该笔交易 value = 0.1 HSK（Blockscout txlist 核实）；部署地址余额实测也是
  0.1 HSK（`0x16345785d8a0000` = 10^17 wei = 0.1 HSK；1 HSK 应为 `0xde0b6b3a7640000`）。
  之前 "余额确为 1 HSK" 的说法是把 10^17 误读成 10^18，特此纠正。
  0.1 HSK 已够用：本次部署＋冒烟共花 0.0649 HSK，剩余 0.0351 HSK。
- 该地址 24 小时内只能领一次，下次可领时间为 2026-11-28 03:20 HKT 之后。

## 3. 结算 token 方案：MockToken 演示 token

- 2026-11-27 查官方文档与公开搜索：HSK 测试网**没有找到官方稳定币/测试 USDC**；
  Circle 水龙头支持的测试网列表里也没有 HSK。因此测试网用自写演示 token。
- `src/mocks/MockToken.sol`（Kimi 写，我逐行 diff 复核）：`PolicyPay Test USD`（`tUSDP`），
  6 位精度，公开 mint，EIP-712 permit（OZ ERC20Permit，域名 "PolicyPay Test USD"/"1"），
  EIP-3009 `receiveWithAuthorization`（与 Aevum MockUSD8 逐行同语义）。
  文件头注明 DEMO ONLY、无价值；**主网必须替换为官方结算 token**。
- 部署脚本 mint 1,000,000 tUSDP 给 deployer。

## 4. 代码来源与改动

- `src/PolicyVault.sol`、`src/InvoiceEscrow.sol`、`src/mocks/MockUSD8.sol`、
  `src/mocks/MockPolicyUSD8.sol`、`test/PolicyPay.t.sol`、`test/Signing.sol`：
  与 Aevum 原件**逐字节相同**（diff 核实），零改动。
- Kimi（K3.1 Pro，max）新写/改写：`src/mocks/MockToken.sol`（新建）、
  `script/DeployPolicyPay.s.sol`（重写为 HSK 版：只允许 chain 133/31337，主网 177 直接 revert）、
  `foundry.toml`（加 `[etherscan] hsk_testnet`，验证尽力而为）、`README.md`（新建）。
  Kimi 会话中途被运行时重启打断，但四个文件均已落盘，我逐个通读复核通过。
- `test/fork/AevumFork.t.sol` 已删除：它 import 不在移植范围的 `Checkout.sol` 且锚定 Aevum 链
  （chain 44005、tUSD8 地址），在 HSK 项目里无法编译；fork 思路按任务要求改为“部署后验证”。
  原件仍在 Aevum 仓库里。
- `foundry.toml`：solc 0.8.24、evm_version 保持 `shanghai`（HSK 为 OP Stack 链，shanghai 可用；
  dry-run 与 anvil 部署均未报错，无需调整）。

## 5. 构建、测试、HSK dry-run（均已跑通）

```bash
export PATH="$HOME/.foundry/bin:$PATH"
cd ~/workspace/agent-earn/hsk/project
forge build   # 通过
forge test    # 通过：49 passed, 0 failed, 0 skipped（2 suites；含 invariant 256 runs / 128000 calls）
```

HSK 测试网 dry-run 模拟（不广播，不花 gas）：

```bash
forge script script/DeployPolicyPay.s.sol --rpc-url hsk_testnet
```

- 结果：模拟成功。预估总 gas 4,758,123，约需 **0.009516246004758123 HSK**。
- 模拟地址（Foundry 默认 sender，真实部署地址会随 deployer 不同而不同，仅供参考）：
  token `0x5b73c5498c1e3b4dba84de0f1833c4a029d90519`、
  vault `0x34a1d3fff3958843c43ad80f30b94c510645c316`、
  escrow `0x90193c961a926261b756d1e5bb255e67ff9498a1`。
- 模拟产物：`broadcast/DeployPolicyPay.s.sol/133/dry-run/run-latest.json`。

## 6. 本地 anvil 全流程冒烟（chain 31337，全部通过）

部署与冒烟用的都是最终要上测试网的同一套字节码与脚本；anvil 只代替链，不代替逻辑。
角色均为一次性随机 key（本轮）：payer `0x19A0177d0Ca3104b35F8e5ABe8b4B4acff70E895`、
agent `0x328a5903b35335336c923FCD7339cC575bFf980E`、
payee `0xF84625bcf9d804C44EE9dC57B3E4371FA28ec673`、
attacker `0x7Aa7AbE278d2B7cED5aD884fa51e716f2559877e`。
金额单位 tUSDP（6 位精度）：session 总 cap 80e6、单笔 cap 40e6、入金 100000e6。

| # | 步骤 | 结果 | tx hash（anvil 本地链） |
|---|---|---|---|
| 1 | 部署 MockToken（mint 1,000,000 给 payer） | 通过 | `0x95c86abd9fd4af70bfb60d30933f12db30a8bd0b577a30251be8ff1f8c8f9b4a` |
| 2 | 部署 PolicyVault `0x7dcb2a7faada2c6432a398a7024d74f698b0be24` | 通过 | `0xdc8eaa9ba3e30f450c17b45fe4676db834bba67a2dc0f82013def5b70be67568` |
| 3 | 部署 InvoiceEscrow `0xd3835df616a726b637daf70defc344342bcb417d` | 通过 | `0xcd74117edb6e9a67222e5836f0e565e3d62b5279fd2f77d3bdd1617e944adfea` |
| 4 | vault.approveEscrow | 通过 | `0x79582314cc4b2c534a0cd7d0e0fa48b300d50444b4d3d21ca95ad3cc9525bd82` |
| 5 | approve vault 100000e6 | 通过 | `0xdc94748ded56cab38f9cddd90e48d28ab46ae82d71c2f679c2d8a6abeea88d46` |
| 6 | fund 100000e6，vault 余额实测 100000000000 | 通过 | `0xf1017d00d3aee2a23851f291339b0d39638caa3b02e2b73f4c174a88a670b6be` |
| 7 | createSession（agent，总 80e6/单笔 40e6，30 天，白名单 payee） | 通过 | `0x63f74dc74dd25b3570bf757ccdbb5ad501f4458a35f0bce9a7413ae45ea8edea` |
| 8 | createInvoice inv1 40e6 | 通过 | `0x90437e956683ba537a6c87784cecb2a3769cb648330dc7ed500f194e3ad52ee0` |
| 9 | payInvoice inv1 40e6（agent），spent 实测 40000000 | 通过 | `0x5d682b9d78142a0c15f45780998b97e6a0c79849985dcec1aba86e8f5073cdca` |
| 10 | 超单笔 cap（40000001）支付 | 拒付 `ExceedsPerTxCap (0x49aeece1)` | —（revert，无 tx） |
| 11 | payInvoice inv2b 40e6（agent，spent 到 80e6 总 cap） | 通过 | `0xa51967489da06fd1cbbde91689d599febd5557708a93298b9578794ae133cd8f` |
| 12 | 超总 cap（1）支付 | 拒付 `ExceedsTotalCap (0x57fe2617)` | —（revert，无 tx） |
| 13 | 非白名单 payee（attacker）支付 | 拒付 `NotPayee (0x56cab67b)` | —（revert，无 tx） |
| 14 | 重复支付 inv1（总 cap 已满时） | 拒付 `ExceedsTotalCap`（cap 校验先于 escrow 状态校验） | —（revert，无 tx） |
| 15 | 重复支付 inv1（cap 仍有 40e6 余量，独立部署复测） | 拒付 `WrongState (0xde4168ba)`，escrow 状态保持 Funded(1) | 首次支付 `0x0f1f02ae96f8a10194f40fdef8c9dd93293322984316c449970cba48700d8f68` |
| 16 | confirmDelivery inv1（release），payee 余额实测 40000000 | 通过 | `0x01ea56d019c904406209fdfe05d7bab2fe744af580341f248db4b4b3b5d33b00` |
| 17 | raiseDispute inv2b + resolveDispute(false)（refund 回 vault） | 通过 | `0xa6a50b0fed3482bdd8041a38a2aad3fb1e5e7bf669aef1a7803bdd616f9454f1` / `0xe6227905d87741269eae4b9b5ce2a27b1353af4afdf47a6cb69f1211f8b9249b` |
| 18 | 退款后 vault 余额实测 99960000000（100000e6 − 已释放的 40e6） | 通过 | —（状态查询） |
| 19 | revokeSession 后再支付 | 拒付 `SessionIsRevoked (0x524d38ba)` | revoke `0xffd36aff2325bd2e468c0b7d08524b5e7dd7b69309badb2255ade9f5f53378ad` |

补充说明：
- 第 14/15 行是同一检查的两种表现：`payInvoice` 先校验 cap 再调 escrow，
  所以 cap 满时重复支付报 `ExceedsTotalCap`，cap 有余量时重复支付报 `WrongState`；两种都等于拒付。
- `releaseAfterChallenge`（3 天挑战期）与 `refundAfterTimeout`（过期后退款）是时间锁路径，
  链上实测需等真实时间，本地只由单元测试（`vm.warp`）覆盖，`forge test` 已通过。
- `fundWithPermit` / `fundWithAuthorization` 同样只由单元测试覆盖（本地冒烟用的是 `approve + fund`）。
- 冒烟脚本：`/tmp/hsk_smoke.sh`（临时的 cast 冒烟脚本；完整日志 `/tmp/hsk_smoke.log`）。
  冒烟中途发现 agent 未注 ETH 导致 `payInvoice` 全部报 gas 估算失败，已修正（agent 注 1 ETH）后重跑全绿；
  属冒烟脚本问题，不是合约问题。
- 教训：手抄 anvil 默认私钥易错，以后一律用助记词派生
  （`cast wallet private-key --mnemonic "test test ... junk" --mnemonic-index 0`）。

## 7. 测试网部署命令（领到 HSK 后执行）

```bash
export PATH="$HOME/.foundry/bin:$PATH"
cd ~/workspace/agent-earn/hsk/project
# 私钥只放进当前 shell 变量，绝不打印、绝不写文件：
PRIVATE_KEY=$(python3 -c "import json;print(json.load(open('/home/hatch/workspace/agent-earn/.secrets/hsk_test_keypair.json'))['private_key'])")
forge script script/DeployPolicyPay.s.sol --rpc-url hsk_testnet --broadcast --private-key "$PRIVATE_KEY"
```

部署成功后核对（把地址换成实际部署地址）：

```bash
cast call <TOKEN> "balanceOf(address)(uint256)" 0x4a29a76EC4D23E00A434451b651C18a21C54fD2D --rpc-url https://testnet.hsk.xyz
cast call <VAULT> "escrow()(address)" --rpc-url https://testnet.hsk.xyz
cast call <VAULT> "token()(address)" --rpc-url https://testnet.hsk.xyz
```

浏览器核对：`https://testnet-explorer.hskchain.net/address/<地址>`、`.../tx/<tx hash>`。

## 8. 未解决项

1. ~~测试网 HSK 未领到~~——已解决：2026-11-27 03:20 HKT 领到 **0.1 HSK**（见 §2 纠正），部署＋冒烟后余 0.0351 HSK，够 P2 演示交易用（每笔约 0.0001–0.0002 HSK）；如下轮需要更多，2026-11-28 03:20 HKT 后可再领一次。
2. 合约浏览器验证未做（Blockscout 验证尽力而为，`foundry.toml` 已配 `[etherscan] hsk_testnet`，未跑 `--verify`）；P3 文档里写源码＋ABI＋字节码哈希校验，不声称已验证。
3. HSP API 文档/测试凭证仍未拿到（RESEARCH.md 已有结论），不影响本次纯链上合约部署；问凭证的邮件已发 hsp_hackathon@hashkey.com，等回信。

## 9. 测试网部署实录（2026-11-27 03:23–03:26 HKT，chain 133）

部署命令（§7 写法，私钥只放当前 shell 变量）：

```bash
forge script script/DeployPolicyPay.s.sol --rpc-url hsk_testnet --broadcast --private-key "$PRIVATE_KEY"
```

实测 gas 价格约 1.000000001 gwei（与 dry-run 时一致）。

| 合约 | 地址 | 部署 tx |
|---|---|---|
| MockToken（tUSDP，6 位精度，mint 1,000,000 给 deployer） | `0x87F0eBf4FC10AD8e69726900c97032456104751B` | `0x783922843b49769f83610c4f35eaac3e01c41edafe295dc96765765eb05e61ca`（gas 1,144,324） |
| PolicyVault | `0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D` | `0x75fe7c677621056de2f9343f7afa20fdbf5f0ceedee3872766832d8a70f6b175`（gas 1,468,116） |
| InvoiceEscrow | `0x8B1b6B427d4164e6e206022878ac5bA27B289C11` | `0xca53b726511384bdc1139083d66290e3c329bd144cfa6451532f5f704904d669`（gas 920,220） |

另两笔部署脚本交易：mint `0x359de2e59693768b82a4c6dade042b991cb65ac0df3ebb2d2fcbfbd0fb788e27`（gas 68,447）、
vault.approveEscrow `0x74c1fc223cf07f06c25b04b87a7d504d6ea6e096fde3682c94fe2ba74e3a5481`（gas 47,421）。
部署 5 笔合计 gas 约 3,648,528，约 0.00365 HSK（dry-run 估算 0.0095 HSK 是偏保守的高估）。
部署后核对通过：deployer tUSDP 余额实测 1,000,000,000,000（= 1,000,000e6）。

浏览器核对：`https://testnet-explorer.hskchain.net/address/<地址>`、`.../tx/<tx hash>`
（注：云端浏览器曾报该域名无法解析，curl 直连 RPC 与 Blockscout API 均可用；
本节全部地址/tx 均经 RPC receipt 与 Blockscout txlist 双重核实。）

## 10. 测试网全流程冒烟（chain 133，2026-11-27 03:24–03:26 HKT，20 项全过）

冒烟脚本：`smoke-testnet.sh`（本目录），完整日志：`TESTNET_SMOKE_2026-11-27.log`。
角色均为本轮一次性新 key：agent `0x4cEF05A71B0b9eeFa8999Bc61DF95388D009f37B`、
payee `0x9Bc208A57011f748195b12498e1EefB867B3e69C`、
attacker `0xe1F810F56dC1606f06AeA3Ce0427a1De366e67E8`（各注 0.02 HSK 当 gas）。
金额单位 tUSDP（6 位精度）：session 总 cap 80e6、单笔 cap 40e6、入金 100000e6。

| # | 步骤 | 结果 | tx hash（HSK 测试网） |
|---|---|---|---|
| 1 | approve vault 100000e6 | 通过 | `0x2ea6870946a3688f13aad523bd3178d6f4cbb74e53a2f7067705db1d9aaa2688` |
| 2 | fund vault 100000e6，vault 余额实测 100000000000 | 通过 | `0xda9d8aa49a39531fd97badc5ba5187ab2ec1d16c9f7ef486a40d49ab8d425dab` |
| 3 | createSession（agent，总 80e6/单笔 40e6，30 天，白名单 payee） | 通过 | `0xf2d3ee186d4fdcc3a3e06b25c5ccf545366278e5e97b3e0be115d06f33c1a347` |
| 4 | createInvoice inv1 40e6 | 通过 | `0x8aebe933a4c13fa0eed2b9bbfa5c0efef880399a6fb65b3b9020d9a6e17d9a07` |
| 5 | payInvoice inv1 40e6（agent） | 通过 | `0x084754e70ca4a5a4a607c1f7258edcaf4833547be01908e3562323665f58d52c` |
| 6 | 重复支付 inv1（总 cap 仍有 40e6 余量） | 拒付 `WrongState (0xde4168ba)` | —（revert，无 tx） |
| 7 | createInvoice inv2 40e6+1 | 通过 | `0xc1bb1541dad6259a80ec780be2590bf0089f17c7fa2d0ccfd21cf07bc22bb3d6` |
| 8 | 超单笔 cap（40000001）支付 | 拒付 `ExceedsPerTxCap (0x49aeece1)` | —（revert，无 tx） |
| 9 | createInvoice inv2b 40e6 | 通过 | `0x7a59847bd5db77c902f344febfaa23f1c4b7ade3935ea480830fe781841cf296` |
| 10 | payInvoice inv2b 40e6（agent，总 cap 达到 80e6） | 通过 | `0x918e4d2795b5e8195c8ba08f837cdfb677756ab55a3066a2da1b0443ad342b4f` |
| 11 | 重复支付 inv1（总 cap 已满） | 拒付 `ExceedsTotalCap (0x57fe2617)`（cap 校验先于 escrow 状态校验） | —（revert，无 tx） |
| 12 | createInvoice inv3 1 | 通过 | `0x1aad7acf9e171133fe5d1b7391ca3f1ba58ded90025a577fdcecc91bc8d67f53` |
| 13 | 超总 cap（1）支付 | 拒付 `ExceedsTotalCap (0x57fe2617)` | —（revert，无 tx） |
| 14 | createInvoice inv4（attacker 为 payee） | 通过 | `0xc38d670b9e635b45a89fc5a117dfbef784c8dc36602284e9ddff77bda16af1db` |
| 15 | 非白名单 payee 支付 | 拒付 `NotPayee (0x56cab67b)` | —（revert，无 tx） |
| 16 | confirmDelivery inv1（release），payee 余额实测 40000000 | 通过 | `0xeb6b2576b200fab66e15762d95fd1ff97978b06cf94d987a67b0dd582904bcbf` |
| 17 | raiseDispute inv2b | 通过 | `0xb5d1096a317c93952097b83693ff33d6c3e0ff88e3b31e07ced198a9a6ae5feb` |
| 18 | resolveDispute inv2b（refund=false，退回 vault），vault 余额实测 99960000000 | 通过 | `0x01f620ce0087dce3f9d14a9fd7536c2c5b60c8e1dc897536c3631576765a1c6e` |
| 19 | revokeSession | 通过 | `0x7d01923cf90d5da5665bb39276dc1cef01e88087d2ad2046dc8b057d3b8e9a3f` |
| 20 | createInvoice inv5 1e6 后支付（已撤销） | 拒付 `SessionIsRevoked (0x524d38ba)` | inv5 创建 `0xcab7a04b3474d9a871e994b2a93d1e6e50e526be564a36b82f293c0ed4c20ea2` |

补充说明：
- 第 6/11 行是同一检查的两种表现，与本地 anvil 冒烟一致：cap 有余量时重复支付报 `WrongState`，
  cap 满时报 `ExceedsTotalCap`；两种都等于拒付。
- `releaseAfterChallenge`（3 天挑战期）与 `refundAfterTimeout`（过期后退款）是时间锁路径，
  链上实测需等真实时间，只由单元测试（`vm.warp`）覆盖，`forge test` 已通过。
- `fundWithPermit` / `fundWithAuthorization` 同样只由单元测试覆盖（测试网冒烟用的是 `approve + fund`）。
- 冒烟结束时 deployer HSK 余额 0.035066587486997891（起始 0.1，支出 0.0649334125130021：
  注资 3×0.02＝0.06＋全部 gas 约 0.00493，均经 receipts 逐笔核对，无缺口）。
