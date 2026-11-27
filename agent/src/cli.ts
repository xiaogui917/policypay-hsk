import { readFile } from 'node:fs/promises';
import {
  createPublicClient,
  createWalletClient,
  http,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { loadAccount } from './accounts.js';
import {
  AGENT_ADDRESS,
  ERC20_ABI,
  HSK_TESTNET_RPC_URL,
  MOCK_TOKEN_ADDRESS,
  POLICY_VAULT_ABI,
  POLICY_VAULT_ADDRESS,
  assertChainId,
  hskTestnet,
} from './config.js';
import {
  appendDecision,
  recordPendingPayment,
  resolvePendingPayment,
  writeDecisionFile,
} from './ledger.js';
import {
  PolicyPayRelayer,
  type ExecutionResult,
  type Invoice,
  type LogStatus,
  type TransactionRecord,
} from './relayer.js';

function createReadClient() {
  return createPublicClient({
    chain: hskTestnet,
    transport: http(HSK_TESTNET_RPC_URL),
  });
}

function createAgentWallet(account: ReturnType<typeof privateKeyToAccount>) {
  return createWalletClient({
    account,
    chain: hskTestnet,
    transport: http(HSK_TESTNET_RPC_URL),
  });
}

async function printStatus(): Promise<void> {
  const publicClient = createReadClient();
  await assertChainId(publicClient);
  const [session, remainingCap, vaultBalance, escrow, token] = await Promise.all([
    publicClient.readContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'session',
    }),
    publicClient.readContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'remainingCap',
    }),
    publicClient.readContract({
      address: MOCK_TOKEN_ADDRESS,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [POLICY_VAULT_ADDRESS],
    }),
    publicClient.readContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'escrow',
    }),
    publicClient.readContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'token',
    }),
  ]);
  console.log(JSON.stringify({
    chainId: hskTestnet.id,
    session: {
      agentSigner: session[0],
      totalCap: session[1].toString(),
      perTxCap: session[2].toString(),
      expiry: session[3].toString(),
      spent: session[4].toString(),
      revoked: session[5],
      active: session[6],
    },
    remainingCap: remainingCap.toString(),
    vaultBalance: vaultBalance.toString(),
    escrow,
    token,
  }, null, 2));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

async function decideCommand(args: string[]): Promise<void> {
  const invoicePath = args[0];
  if (!invoicePath) {
    throw new Error('用法：decide <invoice.json> [--execute]');
  }
  const extraArgs = args.slice(1);
  if (extraArgs.some((arg) => arg !== '--execute')) {
    throw new Error('decide 只支持可选参数 --execute');
  }
  const execute = extraArgs.includes('--execute');
  const invoice = JSON.parse(await readFile(invoicePath, 'utf8')) as Invoice;
  const publicClient = createReadClient();
  await assertChainId(publicClient);
  const agentWallet = execute
    ? createAgentWallet(loadAccount('AGENT_PRIVATE_KEY', AGENT_ADDRESS))
    : undefined;
  const relayer = new PolicyPayRelayer(publicClient, agentWallet);
  const decision = await relayer.decide(invoice);
  let transactions: TransactionRecord[] = [];
  let logStatus: LogStatus = 'skipped';
  let logError: string | undefined;
  let executionFailure: unknown;
  let hasExecutionFailure = false;

  if (execute) {
    let execution: ExecutionResult | undefined;
    try {
      execution = await relayer.executeDecision(decision, {
        onPayInvoiceSuccess: async (record) => {
          await recordPendingPayment(decision, record);
        },
      });
    } catch (error) {
      executionFailure = error;
      hasExecutionFailure = true;
      const partialTxs = typeof error === 'object' && error !== null && 'partialTxs' in error
        ? (error as { partialTxs?: unknown }).partialTxs
        : undefined;
      transactions = Array.isArray(partialTxs) ? partialTxs as TransactionRecord[] : [];
      logStatus = transactions.length > 0 ? 'failed' : 'skipped';
    }

    if (execution) {
      transactions = execution.txs;
      logStatus = execution.logStatus;
      logError = execution.logError;
      const hasPayment = transactions.some((tx) => tx.action === 'payInvoice');
      try {
        if (hasPayment && logStatus === 'logged') {
          await resolvePendingPayment(decision.invoiceId, 'logged');
        } else if (hasPayment && logStatus === 'failed') {
          await resolvePendingPayment(decision.invoiceId, 'failed', transactions.find((tx) => tx.action === 'logDecision'), logError);
        }
      } catch (error) {
        executionFailure = error;
        hasExecutionFailure = true;
      }
    }
  }

  if (execute && (hasExecutionFailure || logStatus === 'failed') && transactions.length === 0) {
    printRecoveryContext(
      hasExecutionFailure ? 'executeDecision 失败' : 'logDecision 失败',
      hasExecutionFailure ? executionFailure : (logError ?? '未知错误'),
      hasExecutionFailure ? logError : undefined,
      transactions,
    );
    console.error(`决策详情：${JSON.stringify(decision, null, 2)}`);
    if (hasExecutionFailure) {
      throw executionFailure instanceof Error ? executionFailure : new Error(String(executionFailure));
    }
    throw new Error(`logDecision 失败：${logError ?? '未知错误'}`);
  }

  const hasRecoveryFailure = hasExecutionFailure || logStatus === 'failed';
  const recoveryCause = hasExecutionFailure
    ? executionFailure
    : new Error(`logDecision 失败：${logError ?? '未知错误'}`);
  const recoveryLogError = hasExecutionFailure ? logError : undefined;
  if (hasRecoveryFailure) {
    printRecoveryContext('决策执行异常恢复', recoveryCause, recoveryLogError, transactions);
  }

  const persistenceFailures: string[] = [];
  let decisionFile: string | undefined;
  if (execute) {
    try {
      await appendDecision(decision, transactions, logStatus);
    } catch (error) {
      const failure = `appendDecision 落盘失败：${errorMessage(error)}`;
      persistenceFailures.push(failure);
      console.error(failure);
    }
    try {
      decisionFile = await writeDecisionFile(decision, transactions, logStatus);
    } catch (error) {
      const failure = `writeDecisionFile 落盘失败：${errorMessage(error)}`;
      persistenceFailures.push(failure);
      console.error(failure);
    }
  }
  for (const tx of transactions) {
    console.log(`${tx.action}: ${tx.hash}\n${tx.explorerUrl}`);
  }
  console.log(JSON.stringify({ decision, transactions, logStatus, logError, decisionFile }, null, 2));

  if (hasRecoveryFailure) {
    throw aggregateRecoveryError('决策执行异常恢复', recoveryCause, recoveryLogError, persistenceFailures);
  }
  if (persistenceFailures.length > 0) {
    throw new Error(persistenceFailures.join('；'));
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case 'status':
      await printStatus();
      return;
    case 'decide':
      await decideCommand(args);
      return;
    case 'demo': {
      const { runDemo } = await import('./demo.js');
      await runDemo();
      return;
    }
    default:
      throw new Error('用法：status | decide <invoice.json> [--execute] | demo');
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
