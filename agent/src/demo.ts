import { randomUUID } from 'node:crypto';
import { mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  stringToHex,
  type Address,
  type Hash,
} from 'viem';
import { loadAccount } from './accounts.js';
import {
  AGENT_ADDRESS,
  ATTACKER_ADDRESS,
  ERC20_ABI,
  HSK_TESTNET_RPC_URL,
  INVOICE_ESCROW_ABI,
  INVOICE_ESCROW_ADDRESS,
  MOCK_TOKEN_ADDRESS,
  OUTCOME,
  PAYER_ADDRESS,
  PAYEE_ADDRESS,
  POLICY_VAULT_ABI,
  POLICY_VAULT_ADDRESS,
  assertChainId,
  explorerTxUrl,
  hskTestnet,
  type Outcome,
} from './config.js';
import {
  appendDecision,
  recordPendingPayment,
  resolvePendingPayment,
  writeDecisionFile,
} from './ledger.js';
import {
  PolicyPayRelayer,
  type Decision,
  type ExecutionResult,
  type Invoice,
  type PaySimulation,
  type TransactionRecord,
} from './relayer.js';

const DEMO_RUN_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'ledger',
  'demo-run-2026-11-27.json',
);
const SESSION_TOTAL_CAP = 80_000_000n;
const SESSION_PER_TX_CAP = 40_000_000n;
const DEMO_AMOUNT = 10_000_000n;
const OVER_PER_TX_AMOUNT = 50_000_000n;
const SEVEN_DAYS = 7 * 24 * 60 * 60;
const THIRTY_DAYS = 30 * 24 * 60 * 60;

type ScenarioStatus = 'running' | 'completed' | 'failed';

interface DemoScenario {
  id: string;
  title: string;
  invoiceId: Hash;
  expectedOutcome: Outcome;
  outcome?: Outcome;
  status: ScenarioStatus;
  decision?: Decision;
  simulation?: PaySimulation;
  transactions: TransactionRecord[];
  verification?: Record<string, string | number | boolean>;
}

interface DemoRun {
  chainId: number;
  status: 'running' | 'completed' | 'failed';
  startedAt: string;
  finishedAt?: string;
  session: {
    agentSigner: Address;
    totalCap: string;
    perTxCap: string;
    expiry: string;
    payees: Address[];
  };
  setupTransactions: TransactionRecord[];
  scenarios: DemoScenario[];
  error?: string;
}

function demoInvoiceId(label: string): Hash {
  return keccak256(stringToHex(`hsk-p2-demo-${label}`));
}

function makeInvoice(label: string, payee: Address, amount: bigint, dueTimestamp: number): Invoice {
  return {
    invoiceId: demoInvoiceId(label),
    payee,
    amount: amount.toString(),
    dueTimestamp,
    description: `PolicyPay HSK P2 demo ${label}`,
    payer: PAYER_ADDRESS,
  };
}

function printTransaction(tx: TransactionRecord): void {
  console.log(`${tx.action}\n  tx hash: ${tx.hash}\n  浏览器: ${tx.explorerUrl}`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function resolveDemoRunFile(forceOverwrite: boolean): Promise<string> {
  if (forceOverwrite) {
    return DEMO_RUN_FILE;
  }
  try {
    await stat(DEMO_RUN_FILE);
  } catch (error) {
    if (
      typeof error === 'object'
      && error !== null
      && 'code' in error
      && (error as { code?: unknown }).code === 'ENOENT'
    ) {
      return DEMO_RUN_FILE;
    }
    throw error;
  }
  // 冻结运行文件已存在时，默认另存时间戳文件；只有显式 --force-overwrite 才覆写。
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(path.dirname(DEMO_RUN_FILE), `demo-run-${timestamp}.json`);
}

function printRecoveryContext(
  context: string,
  error: unknown,
  logError: string | undefined,
  transactions: TransactionRecord[],
): void {
  console.error(`${context}：${errorMessage(error)}`);
  if (logError) {
    console.error(`logDecision 失败原因：${logError}`);
  }
  for (const tx of transactions) {
    console.error(`已发送交易 ${tx.action}：${tx.hash}`);
  }
}

function aggregateRecoveryError(
  context: string,
  error: unknown,
  logError: string | undefined,
  persistenceFailures: string[],
): Error {
  const details = [`${context}：${errorMessage(error)}`];
  if (logError) {
    details.push(`logDecision 失败原因：${logError}`);
  }
  details.push(...persistenceFailures);
  return new Error(details.join('；'));
}

async function persistRecoveryDecision(
  decision: Decision,
  transactions: TransactionRecord[],
  logStatus: ExecutionResult['logStatus'],
): Promise<string[]> {
  const failures: string[] = [];
  try {
    await appendDecision(decision, transactions, logStatus);
  } catch (error) {
    const failure = `appendDecision 落盘失败：${errorMessage(error)}`;
    failures.push(failure);
    console.error(failure);
  }
  try {
    await writeDecisionFile(decision, transactions, logStatus);
  } catch (error) {
    const failure = `writeDecisionFile 落盘失败：${errorMessage(error)}`;
    failures.push(failure);
    console.error(failure);
  }
  return failures;
}

function printSummary(run: DemoRun): void {
  console.log('\n| 场景 | outcome | 动作 | tx hash | 浏览器链接 |');
  console.log('| --- | ---: | --- | --- | --- |');
  for (const scenario of run.scenarios) {
    if (scenario.transactions.length === 0) {
      console.log(`| ${scenario.id} ${scenario.title} | ${scenario.outcome ?? '未完成'} | 无交易 | - | - |`);
      continue;
    }
    for (const tx of scenario.transactions) {
      console.log(`| ${scenario.id} ${scenario.title} | ${scenario.outcome ?? '未完成'} | ${tx.action} | ${tx.hash} | ${tx.explorerUrl} |`);
    }
  }
}

export async function runDemo(): Promise<void> {
  const demoRunFile = await resolveDemoRunFile(process.argv.includes('--force-overwrite'));
  const payerAccount = loadAccount('PAYER_PRIVATE_KEY', PAYER_ADDRESS);
  const agentAccount = loadAccount('AGENT_PRIVATE_KEY', AGENT_ADDRESS);
  const publicClient = createPublicClient({
    chain: hskTestnet,
    transport: http(HSK_TESTNET_RPC_URL),
  });
  const payerWallet = createWalletClient({
    account: payerAccount,
    chain: hskTestnet,
    transport: http(HSK_TESTNET_RPC_URL),
  });
  const agentWallet = createWalletClient({
    account: agentAccount,
    chain: hskTestnet,
    transport: http(HSK_TESTNET_RPC_URL),
  });
  const relayer = new PolicyPayRelayer(publicClient, agentWallet);
  await assertChainId(publicClient);

  const now = Math.floor(Date.now() / 1000);
  const dueTimestamp = now + SEVEN_DAYS;
  const expiry = now + THIRTY_DAYS;
  const run: DemoRun = {
    chainId: hskTestnet.id,
    status: 'running',
    startedAt: new Date().toISOString(),
    session: {
      agentSigner: AGENT_ADDRESS,
      totalCap: SESSION_TOTAL_CAP.toString(),
      perTxCap: SESSION_PER_TX_CAP.toString(),
      expiry: expiry.toString(),
      payees: [PAYEE_ADDRESS],
    },
    setupTransactions: [],
    scenarios: [],
  };
  let activeScenario: DemoScenario | undefined;

  async function persist(): Promise<void> {
    await mkdir(path.dirname(demoRunFile), { recursive: true });
    const temporaryPath = `${demoRunFile}.tmp-${process.pid}-${randomUUID()}`;
    try {
      await writeFile(temporaryPath, `${JSON.stringify(run, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
      await rename(temporaryPath, demoRunFile);
    } finally {
      try {
        await unlink(temporaryPath);
      } catch {
      }
    }
  }

  async function submitPayer(action: string, send: () => Promise<Hash>): Promise<TransactionRecord> {
    await assertChainId(publicClient);
    await assertChainId(payerWallet);
    const hash = await send();
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') {
      throw new Error(`${action} 交易未成功：${hash}`);
    }
    const tx: TransactionRecord = {
      action,
      hash,
      explorerUrl: explorerTxUrl(hash),
      status: 'success',
      blockNumber: receipt.blockNumber.toString(),
    };
    printTransaction(tx);
    return tx;
  }

  async function startScenario(
    id: string,
    title: string,
    expectedOutcome: Outcome,
    invoice: Invoice,
  ): Promise<DemoScenario> {
    console.log(`\n=== ${id} ${title} ===`);
    const scenario: DemoScenario = {
      id,
      title,
      invoiceId: invoice.invoiceId,
      expectedOutcome,
      status: 'running',
      transactions: [],
    };
    run.scenarios.push(scenario);
    await persist();
    return scenario;
  }

  async function createInvoice(scenario: DemoScenario, invoice: Invoice): Promise<void> {
    const tx = await submitPayer(`${scenario.id} createInvoice`, () => payerWallet.writeContract({
      address: INVOICE_ESCROW_ADDRESS,
      abi: INVOICE_ESCROW_ABI,
      functionName: 'createInvoice',
      args: [invoice.invoiceId, invoice.payee, BigInt(invoice.amount), BigInt(invoice.dueTimestamp)],
      account: payerAccount,
      chain: hskTestnet,
    }));
    scenario.transactions.push(tx);
    await persist();
  }

  async function decideAndExecute(
    scenario: DemoScenario,
    invoice: Invoice,
    captureRevokeSimulation = false,
  ): Promise<Decision> {
    const [payeeBalanceBefore, vaultBalanceBefore, storedInvoiceBefore] = await Promise.all([
      publicClient.readContract({
        address: MOCK_TOKEN_ADDRESS,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [invoice.payee],
      }),
      publicClient.readContract({
        address: MOCK_TOKEN_ADDRESS,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [POLICY_VAULT_ADDRESS],
      }),
      publicClient.readContract({
        address: INVOICE_ESCROW_ADDRESS,
        abi: INVOICE_ESCROW_ABI,
        functionName: 'invoices',
        args: [invoice.invoiceId],
      }),
    ]);
    const agentNonceBefore = captureRevokeSimulation
      ? await publicClient.getTransactionCount({ address: AGENT_ADDRESS })
      : undefined;
    const decision = await relayer.decide(invoice);
    scenario.decision = decision;
    scenario.outcome = decision.outcome;
    console.log(`${scenario.id} 决策：\n${JSON.stringify(decision, null, 2)}`);

    if (decision.outcome !== scenario.expectedOutcome) {
      const message = `${scenario.id} outcome 不符合预期：期望 ${scenario.expectedOutcome}，实际 ${decision.outcome}`;
      console.error(message);
      throw new Error(message);
    }

    let execution: ExecutionResult;
    try {
      execution = await relayer.executeDecision(decision, {
        onPayInvoiceSuccess: async (record) => {
          await recordPendingPayment(decision, record);
        },
      });
    } catch (error) {
      const partialTxs = typeof error === 'object' && error !== null && 'partialTxs' in error
        ? (error as { partialTxs?: unknown }).partialTxs
        : undefined;
      const transactions = Array.isArray(partialTxs) ? partialTxs as TransactionRecord[] : [];
      scenario.transactions.push(...transactions);
      printRecoveryContext(`${scenario.id} executeDecision 失败`, error, undefined, transactions);
      if (transactions.length > 0) {
        const persistenceFailures = await persistRecoveryDecision(decision, transactions, 'failed');
        throw aggregateRecoveryError(
          `${scenario.id} executeDecision 失败`,
          error,
          undefined,
          persistenceFailures,
        );
      }
      throw error;
    }
    scenario.transactions.push(...execution.txs);
    for (const tx of execution.txs) {
      printTransaction(tx);
    }

    const hasPayment = execution.txs.some((tx) => tx.action === 'payInvoice');
    if (execution.logStatus === 'failed') {
      if (hasPayment) {
        try {
          await resolvePendingPayment(invoice.invoiceId, 'failed', execution.txs.find((tx) => tx.action === 'logDecision'), execution.logError);
        } catch (error) {
          printRecoveryContext(
            `${scenario.id} resolvePendingPayment 失败`,
            error,
            execution.logError,
            execution.txs,
          );
          const persistenceFailures = await persistRecoveryDecision(decision, execution.txs, execution.logStatus);
          throw aggregateRecoveryError(
            `${scenario.id} resolvePendingPayment 失败`,
            error,
            execution.logError,
            persistenceFailures,
          );
        }
      }
      if (hasPayment || execution.txs.length > 0) {
        printRecoveryContext(
          `${scenario.id} logDecision 失败`,
          execution.logError ?? '未知错误',
          undefined,
          execution.txs,
        );
        const persistenceFailures = await persistRecoveryDecision(decision, execution.txs, 'failed');
        throw aggregateRecoveryError(
          `${scenario.id} logDecision 失败`,
          execution.logError ?? '未知错误',
          undefined,
          persistenceFailures,
        );
      }
      throw new Error(`${scenario.id} logDecision 失败：${execution.logError ?? '未知错误'}`);
    }

    if (captureRevokeSimulation) {
      const simulation = await relayer.simulatePay(invoice);
      decision.simulation = simulation;
      scenario.simulation = simulation;
      console.log(`${scenario.id} simulatePay 证据：${JSON.stringify(simulation)}`);
    }

    if (decision.outcome === OUTCOME.APPROVED) {
      const hasDecisionLog = execution.txs.some((tx) => tx.action === 'logDecision');
      if (!hasPayment || !hasDecisionLog || execution.logStatus !== 'logged') {
        throw new Error(`${scenario.id} APPROVED 场景必须完成 payInvoice 与 logDecision`);
      }
    } else {
      const [payeeBalanceAfter, vaultBalanceAfter, storedInvoiceAfter] = await Promise.all([
        publicClient.readContract({
          address: MOCK_TOKEN_ADDRESS,
          abi: ERC20_ABI,
          functionName: 'balanceOf',
          args: [invoice.payee],
        }),
        publicClient.readContract({
          address: MOCK_TOKEN_ADDRESS,
          abi: ERC20_ABI,
          functionName: 'balanceOf',
          args: [POLICY_VAULT_ADDRESS],
        }),
        publicClient.readContract({
          address: INVOICE_ESCROW_ADDRESS,
          abi: INVOICE_ESCROW_ABI,
          functionName: 'invoices',
          args: [invoice.invoiceId],
        }),
      ]);
      const payInvoiceAttempted = execution.txs.some((tx) => tx.action === 'payInvoice');
      const expectedInvoiceStatus = scenario.id === 'S4' ? 2 : 0;
      if (
        payInvoiceAttempted
        || storedInvoiceBefore[6] !== expectedInvoiceStatus
        || storedInvoiceAfter[6] !== expectedInvoiceStatus
        || storedInvoiceAfter[6] !== storedInvoiceBefore[6]
        || payeeBalanceAfter !== payeeBalanceBefore
        || vaultBalanceAfter !== vaultBalanceBefore
      ) {
        throw new Error(`${scenario.id} 拒付场景核对失败：payInvoice、发票状态或余额发生变化`);
      }
      scenario.verification = {
        ...scenario.verification,
        payInvoiceAttempted,
        invoiceStatusBefore: storedInvoiceBefore[6],
        invoiceStatusAfter: storedInvoiceAfter[6],
        payeeBalanceBefore: payeeBalanceBefore.toString(),
        payeeBalanceAfter: payeeBalanceAfter.toString(),
        vaultBalanceBefore: vaultBalanceBefore.toString(),
        vaultBalanceAfter: vaultBalanceAfter.toString(),
      };
    }

    if (captureRevokeSimulation) {
      const simulation = decision.simulation;
      if (!simulation || simulation.success || !simulation.revertReason?.includes('SessionIsRevoked')) {
        throw new Error('S6 未捕获预期的 SessionIsRevoked 模拟 revert');
      }
      if (execution.txs.length !== 0) {
        throw new Error('S6 relayer 不应发送任何交易');
      }
      const agentNonceAfter = await publicClient.getTransactionCount({ address: AGENT_ADDRESS });
      if (agentNonceBefore === undefined || agentNonceAfter !== agentNonceBefore) {
        throw new Error('S6 agent nonce 发生变化，relayer 可能发送了交易');
      }
      scenario.verification = {
        ...scenario.verification,
        relayerTransactions: execution.txs.length,
        agentNonceBefore,
        agentNonceAfter,
      };
    }

    const persistenceFailures = await persistRecoveryDecision(decision, execution.txs, execution.logStatus);
    if (persistenceFailures.length > 0) {
      throw new Error(`${scenario.id} 决策落盘失败：${persistenceFailures.join('；')}`);
    }
    await persist();
    if (hasPayment && execution.logStatus === 'logged') {
      try {
        await resolvePendingPayment(invoice.invoiceId, 'logged');
      } catch (error) {
        printRecoveryContext(
          `${scenario.id} resolvePendingPayment 失败`,
          error,
          execution.logError,
          execution.txs,
        );
        throw aggregateRecoveryError(
          `${scenario.id} resolvePendingPayment 失败`,
          error,
          execution.logError,
          [],
        );
      }
    }
    return decision;
  }

  async function completeScenario(scenario: DemoScenario): Promise<void> {
    scenario.status = 'completed';
    await persist();
    console.log(`${scenario.id} 完成`);
  }

  try {
    const setupTx = await submitPayer('createSession', () => payerWallet.writeContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'createSession',
      args: [AGENT_ADDRESS, SESSION_TOTAL_CAP, SESSION_PER_TX_CAP, BigInt(expiry), [PAYEE_ADDRESS]],
      account: payerAccount,
      chain: hskTestnet,
    }));
    run.setupTransactions.push(setupTx);
    await persist();

    const d1 = makeInvoice('D1', PAYEE_ADDRESS, DEMO_AMOUNT, dueTimestamp);
    activeScenario = await startScenario('S1', '正常托管放款', OUTCOME.APPROVED, d1);
    const payeeBefore = await publicClient.readContract({
      address: MOCK_TOKEN_ADDRESS,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [PAYEE_ADDRESS],
    });
    await createInvoice(activeScenario, d1);
    await decideAndExecute(activeScenario, d1);
    const confirmTx = await submitPayer('S1 confirmDelivery', () => payerWallet.writeContract({
      address: INVOICE_ESCROW_ADDRESS,
      abi: INVOICE_ESCROW_ABI,
      functionName: 'confirmDelivery',
      args: [d1.invoiceId],
      account: payerAccount,
      chain: hskTestnet,
    }));
    activeScenario.transactions.push(confirmTx);
    const d1Stored = await publicClient.readContract({
      address: INVOICE_ESCROW_ADDRESS,
      abi: INVOICE_ESCROW_ABI,
      functionName: 'invoices',
      args: [d1.invoiceId],
    });
    const payeeAfter = await publicClient.readContract({
      address: MOCK_TOKEN_ADDRESS,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [PAYEE_ADDRESS],
    });
    if (d1Stored[6] !== 2 || payeeAfter - payeeBefore !== DEMO_AMOUNT) {
      throw new Error('S1 核对失败：发票未 Released 或 payee 余额未增加 10000000');
    }
    activeScenario.verification = {
      invoiceStatus: 'Released',
      payeeBalanceBefore: payeeBefore.toString(),
      payeeBalanceAfter: payeeAfter.toString(),
      payeeBalanceIncrease: (payeeAfter - payeeBefore).toString(),
    };
    await completeScenario(activeScenario);
    activeScenario = undefined;

    const d2 = makeInvoice('D2', PAYEE_ADDRESS, OVER_PER_TX_AMOUNT, dueTimestamp);
    activeScenario = await startScenario('S2', '超单笔上限拒付', OUTCOME.REJECTED_EXCEEDS_PER_TX_CAP, d2);
    await createInvoice(activeScenario, d2);
    await decideAndExecute(activeScenario, d2);
    await completeScenario(activeScenario);
    activeScenario = undefined;

    const d3 = makeInvoice('D3', ATTACKER_ADDRESS, DEMO_AMOUNT, dueTimestamp);
    activeScenario = await startScenario('S3', '非白名单拒付', OUTCOME.REJECTED_NOT_PAYEE, d3);
    await createInvoice(activeScenario, d3);
    await decideAndExecute(activeScenario, d3);
    await completeScenario(activeScenario);
    activeScenario = undefined;

    activeScenario = await startScenario('S4', '重复提交拒付', OUTCOME.REJECTED_DUPLICATE, d1);
    await decideAndExecute(activeScenario, d1);
    activeScenario.verification = {
      ...activeScenario.verification,
      reusedInvoice: 'D1',
    };
    await completeScenario(activeScenario);
    activeScenario = undefined;

    const d5 = makeInvoice('D5', PAYEE_ADDRESS, DEMO_AMOUNT, dueTimestamp);
    activeScenario = await startScenario('S5', '争议退款', OUTCOME.APPROVED, d5);
    const vaultBefore = await publicClient.readContract({
      address: MOCK_TOKEN_ADDRESS,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [POLICY_VAULT_ADDRESS],
    });
    await createInvoice(activeScenario, d5);
    await decideAndExecute(activeScenario, d5);
    const vaultAfterFunding = await publicClient.readContract({
      address: MOCK_TOKEN_ADDRESS,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [POLICY_VAULT_ADDRESS],
    });
    const disputeTx = await submitPayer('S5 raiseDispute', () => payerWallet.writeContract({
      address: INVOICE_ESCROW_ADDRESS,
      abi: INVOICE_ESCROW_ABI,
      functionName: 'raiseDispute',
      args: [d5.invoiceId],
      account: payerAccount,
      chain: hskTestnet,
    }));
    activeScenario.transactions.push(disputeTx);
    await persist();
    const resolveTx = await submitPayer('S5 resolveDispute(false)', () => payerWallet.writeContract({
      address: INVOICE_ESCROW_ADDRESS,
      abi: INVOICE_ESCROW_ABI,
      functionName: 'resolveDispute',
      args: [d5.invoiceId, false],
      account: payerAccount,
      chain: hskTestnet,
    }));
    activeScenario.transactions.push(resolveTx);
    const d5Stored = await publicClient.readContract({
      address: INVOICE_ESCROW_ADDRESS,
      abi: INVOICE_ESCROW_ABI,
      functionName: 'invoices',
      args: [d5.invoiceId],
    });
    const vaultAfterRefund = await publicClient.readContract({
      address: MOCK_TOKEN_ADDRESS,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [POLICY_VAULT_ADDRESS],
    });
    if (vaultBefore - vaultAfterFunding !== DEMO_AMOUNT) {
      throw new Error('S5 核对失败：createInvoice 后 vault 余额未减少 10000000');
    }
    if (d5Stored[6] !== 3 || vaultAfterRefund - vaultAfterFunding !== DEMO_AMOUNT) {
      throw new Error('S5 核对失败：发票未 Refunded 或 vault 余额未回升 10000000');
    }
    activeScenario.verification = {
      invoiceStatus: 'Refunded',
      vaultBalanceBefore: vaultBefore.toString(),
      vaultBalanceAfterFunding: vaultAfterFunding.toString(),
      vaultBalanceAfterRefund: vaultAfterRefund.toString(),
      vaultBalanceEscrowed: (vaultBefore - vaultAfterFunding).toString(),
      vaultBalanceRecovery: (vaultAfterRefund - vaultAfterFunding).toString(),
    };
    await completeScenario(activeScenario);
    activeScenario = undefined;

    const d6 = makeInvoice('D6', PAYEE_ADDRESS, DEMO_AMOUNT, dueTimestamp);
    activeScenario = await startScenario('S6', '撤销后立即阻断', OUTCOME.REJECTED_SESSION_INVALID, d6);
    const revokeTx = await submitPayer('S6 revokeSession', () => payerWallet.writeContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'revokeSession',
      account: payerAccount,
      chain: hskTestnet,
    }));
    activeScenario.transactions.push(revokeTx);
    await persist();
    await createInvoice(activeScenario, d6);
    await decideAndExecute(activeScenario, d6, true);
    activeScenario.verification = {
      ...activeScenario.verification,
      offchainReason: 'session 已撤销，logDecision 无法上链；仅链下记录并保留 simulatePay revert 证据',
    };
    await completeScenario(activeScenario);
    activeScenario = undefined;

    run.status = 'completed';
    run.finishedAt = new Date().toISOString();
    await persist();
    console.log(`\n演示完成，台账：${demoRunFile}`);
    printSummary(run);
  } catch (error) {
    if (activeScenario) {
      activeScenario.status = 'failed';
    }
    run.status = 'failed';
    run.finishedAt = new Date().toISOString();
    run.error = error instanceof Error ? error.message : String(error);
    try {
      await persist();
    } catch (persistError) {
      console.error(`演示台账写入失败：${persistError instanceof Error ? persistError.message : String(persistError)}`);
    }
    console.error(`演示失败，已停止：${run.error}`);
    printSummary(run);
    throw error;
  }
}

const isMain = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  runDemo().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
