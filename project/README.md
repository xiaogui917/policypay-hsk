# Aevum PolicyPay on HSK Chain

本项目将 Aevum PolicyPay 的 `PolicyVault` 与 `InvoiceEscrow` 两份合约移植到 HSK Chain 测试网，用于 HSK Chain Horizon Hackathon Track 2。

- 测试网 Chain ID：`133`
- RPC：`https://testnet.hsk.xyz`
- 浏览器：`https://testnet-explorer.hskchain.net`
- 部署脚本仅允许 HSK 测试网（`133`）和本地 Anvil 演练（`31337`）；HSK 主网（`177`）禁止使用。

## 结算 token 方案

截至 2026-11-27 的调查，HSK 测试网未找到官方稳定币或测试 USDC，Circle 水龙头也不支持 HSK。因此，测试网部署使用 `src/mocks/MockToken.sol` 提供的演示 token：`PolicyPay Test USD`（`tUSDP`），精度为 6 位，支持 EIP-712 permit 和 EIP-3009 `receiveWithAuthorization`。

`MockToken` 允许任何人 mint，仅供演示、没有价值；主网部署必须替换为官方结算 token，不能使用该演示 token。

## 常用命令

构建：

```bash
forge build
```

测试：

```bash
forge test
```

## 测试币水龙头

在浏览器打开 `https://faucet.hsk.xyz`，完成 reCAPTCHA v2 后领取 HSK 测试网测试币。

## 部署

执行前在当前 shell 中通过 `PRIVATE_KEY` 环境变量提供仅用于测试网的私钥，再通过环境变量引用它；私钥绝不写进仓库：

```bash
forge script script/DeployPolicyPay.s.sol --rpc-url hsk_testnet --broadcast --private-key "$PRIVATE_KEY"
```

脚本会部署 `MockToken`，向 deployer mint `1_000_000e6`，随后部署 `PolicyVault` 和 `InvoiceEscrow`，并由 vault 批准 escrow。

部署 keypair 只能用于测试网，存放在 `.secrets`，不得提交到仓库。
