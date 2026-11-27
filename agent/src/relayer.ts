import {
  BaseError,
  ContractFunctionRevertedError,
  decodeErrorResult,
  getAddress,
  isAddress,
  keccak256,
  stringToHex,
  zeroAddress,
  type Abi,
  type Account,
  type Address,
  type Hash,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
  type WalletClient,
} from 'viem';
import {
  AGENT_ADDRESS,
  ERC20_ABI,
  ERC20_ERRORS_ABI,
  INVOICE_ESCROW_ABI,
  INVOICE_ESCROW_ADDRESS,
  MOCK_TOKEN_ADDRESS,
  OUTCOME,
  OWNABLE_ERRORS_ABI,
  POLICY_VAULT_ABI,
  POLICY_VAULT_ADDRESS,
  assertChainId,
  explorerTxUrl,
  hskTestnet,
  type Outcome,
} from './config.js';
import { recordPendingTransaction } from './ledger.js';

export interface Invoice {
  invoiceId: Hash;
  payee: Address;
  amount: string;
  dueTimestamp: number;
  description: string;
  payer: Address;
}

export interface DecisionChecks {
  validFormat: boolean;
  invoiceRegistered: boolean;
  invoiceOpen: boolean;
  sessionValid: boolean;
  payeeAllowed: boolean;
  withinPerTxCap: boolean;
  withinRemainingCap: boolean;
  vaultHasBalance: boolean;
  invoiceNotExpired: boolean;
}

export interface PaySimulation {
  success: boolean;
  revertReason: string | null;
}

export interface Decision {
  invoiceId: Hash;
  payee: Address;
  amount: string;
  dueTimestamp: number;
  outcome: Outcome;
  reason: string;
  checks: DecisionChecks;
  decisionHash: Hash;
  decidedAt: string;
  simulation?: PaySimulation;
}

export type DecisionPayload = Omit<Decision, 'decisionHash' | 'decidedAt' | 'simulation'>;

export interface TransactionRecord {
  action: string;
  hash: Hash;
  explorerUrl: string;
  status: 'success' | 'pending';
  blockNumber: string | null;
}

export type LogStatus = 'logged' | 'failed' | 'skipped';

export interface ExecutionHooks {
  onPayInvoiceSuccess?: (record: TransactionRecord) => Promise<void>;
}

export interface ExecutionResult {
  receipts: TransactionReceipt[];
  txs: TransactionRecord[];
  logStatus: LogStatus;
  logError?: string;
}

interface NormalizedInvoice {
  invoiceId: Hash;
  payee: Address;
  amount: string;
  dueTimestamp: number;
}

interface SubmittedTransaction {
  receipt: TransactionReceipt;
  record: TransactionRecord;
}

type AgentTransactionAction = 'payInvoice' | 'logDecision';

interface SubmittedTransactionError extends Error {
  submittedTxHash?: Hash;
  submittedTxAction?: AgentTransactionAction;
  partialTxs?: TransactionRecord[];
}

function asSubmittedTransactionError(error: unknown): SubmittedTransactionError {
  return (error instanceof Error ? error : new Error(String(error))) as SubmittedTransactionError;
}

function pendingTransactionFromError(error: unknown): TransactionRecord | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const submittedTxHash = (error as { submittedTxHash?: unknown }).submittedTxHash;
  const submittedTxAction = (error as { submittedTxAction?: unknown }).submittedTxAction;
  const partialTxs = (error as { partialTxs?: unknown }).partialTxs;
  if (
    typeof submittedTxHash !== 'string'
    || typeof submittedTxAction !== 'string'
    || !Array.isArray(partialTxs)
  ) {
    return undefined;
  }
  return (partialTxs as TransactionRecord[]).find(
    (tx) => tx.status === 'pending' && tx.hash === submittedTxHash && tx.action === submittedTxAction,
  );
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      sorted[key] = canonicalize(source[key]);
    }
    return sorted;
  }
  return value;
}

// 本函数输出与修复前逐字节一致，现有 6 条决策哈希不受影响。
export function canonicalDecisionJson(payload: DecisionPayload): string {
  const checkKeys = [
    'validFormat',
    'invoiceRegistered',
    'invoiceOpen',
    'sessionValid',
    'payeeAllowed',
    'withinPerTxCap',
    'withinRemainingCap',
    'vaultHasBalance',
    'invoiceNotExpired',
  ] as const;
  const checks = {} as DecisionChecks;
  for (const key of checkKeys) {
    if (!Object.prototype.hasOwnProperty.call(payload.checks, key)) {
      throw new Error(`决策 checks 缺少规范键：${key}`);
    }
    checks[key] = payload.checks[key];
  }
  const selected: DecisionPayload = {
    invoiceId: payload.invoiceId,
    payee: payload.payee,
    amount: payload.amount,
    dueTimestamp: payload.dueTimestamp,
    outcome: payload.outcome,
    reason: payload.reason,
    checks,
  };
  return JSON.stringify(canonicalize(selected));
}

export function computeDecisionHash(payload: DecisionPayload): Hash {
  return keccak256(stringToHex(canonicalDecisionJson(payload)));
}

function validateInvoice(invoice: Invoice): void {
  if (invoice === null || typeof invoice !== 'object') {
    throw new Error('发票格式错误：输入必须是 JSON 对象');
  }
  const errors: string[] = [];
  if (typeof invoice.invoiceId !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(invoice.invoiceId)) {
    errors.push('invoiceId 必须是 bytes32 hex');
  }
  if (typeof invoice.payee !== 'string' || !isAddress(invoice.payee)) {
    errors.push('payee 必须是合法地址');
  }
  if (typeof invoice.amount !== 'string' || !/^[0-9]+$/.test(invoice.amount) || BigInt(invoice.amount) <= 0n) {
    errors.push('amount 必须是大于 0 的 base units 字符串');
  }
  if (typeof invoice.dueTimestamp !== 'number' || !Number.isSafeInteger(invoice.dueTimestamp) || invoice.dueTimestamp <= 0) {
    errors.push('dueTimestamp 必须是大于 0 的 unix 秒数字');
  }
  if (errors.length > 0) {
    throw new Error(`发票格式错误：${errors.join('；')}`);
  }
}

function normalizeInvoice(invoice: Invoice): NormalizedInvoice {
  validateInvoice(invoice);
  return {
    invoiceId: invoice.invoiceId.toLowerCase() as Hash,
    payee: getAddress(invoice.payee),
    amount: BigInt(invoice.amount).toString(),
    dueTimestamp: invoice.dueTimestamp,
  };
}

function emptyChecks(): DecisionChecks {
  return {
    validFormat: true,
    invoiceRegistered: false,
    invoiceOpen: false,
    sessionValid: false,
    payeeAllowed: false,
    withinPerTxCap: false,
    withinRemainingCap: false,
    vaultHasBalance: false,
    invoiceNotExpired: false,
  };
}

function makeDecision(
  invoice: NormalizedInvoice,
  outcome: Outcome,
  reason: string,
  checks: DecisionChecks,
): Decision {
  const payload: DecisionPayload = {
    ...invoice,
    outcome,
    reason,
    checks,
  };
  return {
    ...payload,
    decisionHash: computeDecisionHash(payload),
    decidedAt: new Date().toISOString(),
  };
}

function assertDecisionHash(decision: Decision): void {
  const payload: DecisionPayload = {
    invoiceId: decision.invoiceId,
    payee: decision.payee,
    amount: decision.amount,
    dueTimestamp: decision.dueTimestamp,
    outcome: decision.outcome,
    reason: decision.reason,
    checks: decision.checks,
  };
  if (computeDecisionHash(payload) !== decision.decisionHash) {
    throw new Error('decisionHash 校验失败：决策内容与哈希不一致');
  }
}

function extractRevertData(candidate: unknown): Hex | undefined {
  if (typeof candidate !== 'object' || candidate === null || !('data' in candidate)) {
    return undefined;
  }
  const data = (candidate as { data?: unknown }).data;
  if (typeof data === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(data)) {
    return data as Hex;
  }
  if (typeof data === 'object' && data !== null && 'data' in data) {
    const nestedData = (data as { data?: unknown }).data;
    if (typeof nestedData === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(nestedData)) {
      return nestedData as Hex;
    }
  }
  return undefined;
}

function decodedErrorReason(
  decoded: { errorName: string; args?: readonly unknown[] },
  reason: string | undefined,
): string {
  if (decoded.errorName === 'Error' || decoded.errorName === 'Panic') {
    if (reason) {
      return reason;
    }
    const argument = decoded.args?.[0];
    if (argument !== undefined) {
      const argumentReason = String(argument);
      if (argumentReason) {
        return argumentReason;
      }
    }
  }
  return decoded.errorName;
}

function revertReason(error: unknown): string {
  if (error instanceof BaseError) {
    const revert = error.walk((candidate) => candidate instanceof ContractFunctionRevertedError);
    let rawData: Hex | undefined;
    if (revert instanceof ContractFunctionRevertedError) {
      if (revert.data && typeof revert.data === 'object' && 'errorName' in revert.data) {
        return decodedErrorReason(revert.data, revert.reason);
      }
      rawData = extractRevertData(revert)
        ?? (revert.raw && /^0x[0-9a-fA-F]{8,}$/.test(revert.raw) ? revert.raw : undefined);
    }
    if (!rawData) {
      const dataError = error.walk((candidate) => extractRevertData(candidate) !== undefined);
      rawData = dataError ? extractRevertData(dataError) : undefined;
    }
    if (rawData) {
      const errorAbis: Abi[] = [
        POLICY_VAULT_ABI,
        INVOICE_ESCROW_ABI,
        OWNABLE_ERRORS_ABI,
        ERC20_ERRORS_ABI,
      ];
      for (const abi of errorAbis) {
        try {
          const decoded = decodeErrorResult({ abi, data: rawData });
          return decodedErrorReason(
            decoded,
            revert instanceof ContractFunctionRevertedError ? revert.reason : undefined,
          );
        } catch {
          continue;
        }
      }
    }
    if (revert instanceof ContractFunctionRevertedError && revert.reason) {
      return revert.reason;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

export class PolicyPayRelayer {
  constructor(
    private readonly publicClient: PublicClient,
    private readonly agentWallet?: WalletClient,
  ) {}

  async decide(invoiceInput: Invoice): Promise<Decision> {
    await assertChainId(this.publicClient);
    const invoice = normalizeInvoice(invoiceInput);
    const amount = BigInt(invoice.amount);
    const checks = emptyChecks();
    const blockNumber = await this.publicClient.getBlockNumber();
    const block = await this.publicClient.getBlock({ blockNumber });

    const session = await this.publicClient.readContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'session',
      blockNumber,
    });
    if (!session[6] || session[5] || block.timestamp > session[3]) {
      const reason = block.timestamp > session[3]
        ? 'session 已过期；logDecision 无法上链，仅链下记录'
        : 'session 不存在、已撤销或未激活；logDecision 无法上链，仅链下记录';
      return makeDecision(invoice, OUTCOME.REJECTED_SESSION_INVALID, reason, checks);
    }
    const expectedAgent = this.agentWallet?.account?.address ?? AGENT_ADDRESS;
    if (getAddress(session[0]) !== getAddress(expectedAgent)) {
      return makeDecision(
        invoice,
        OUTCOME.REJECTED_SESSION_INVALID,
        'session.agentSigner 与期望 agent 不一致；logDecision 无法上链，仅链下记录',
        checks,
      );
    }
    checks.sessionValid = true;

    const storedInvoice = await this.publicClient.readContract({
      address: INVOICE_ESCROW_ADDRESS,
      abi: INVOICE_ESCROW_ABI,
      functionName: 'invoices',
      args: [invoice.invoiceId],
      blockNumber,
    });
    if (storedInvoice[1].toLowerCase() === zeroAddress) {
      return makeDecision(invoice, OUTCOME.REJECTED_INVOICE_NOT_FOUND, '链上不存在该发票，拒绝支付', checks);
    }
    checks.invoiceRegistered = true;
    if (storedInvoice[6] !== 0) {
      return makeDecision(invoice, OUTCOME.REJECTED_DUPLICATE, '发票链上状态不是 Open，视为已处理或重复提交', checks);
    }
    checks.invoiceOpen = true;

    const mismatchedFields: string[] = [];
    if (getAddress(storedInvoice[1]) !== getAddress(invoice.payee)) {
      mismatchedFields.push('payee');
    }
    if (storedInvoice[2] !== amount) {
      mismatchedFields.push('amount');
    }
    if (storedInvoice[3] !== BigInt(invoice.dueTimestamp)) {
      mismatchedFields.push('dueTimestamp');
    }
    if (mismatchedFields.length > 0) {
      // 输入所描述的发票在链上不存在（字段对不上），故映射为 REJECTED_INVOICE_NOT_FOUND（8）。
      return makeDecision(
        invoice,
        OUTCOME.REJECTED_INVOICE_NOT_FOUND,
        `输入发票字段与链上记录不一致：${mismatchedFields.join('、')}（以链上为准，拒绝支付）`,
        checks,
      );
    }

    const payeeAllowed = await this.publicClient.readContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'isPayeeAllowed',
      args: [invoice.payee],
      blockNumber,
    });
    if (!payeeAllowed) {
      return makeDecision(invoice, OUTCOME.REJECTED_NOT_PAYEE, '收款人不在 session 白名单', checks);
    }
    checks.payeeAllowed = true;

    if (amount > session[2]) {
      return makeDecision(invoice, OUTCOME.REJECTED_EXCEEDS_PER_TX_CAP, '发票金额超过 session 单笔上限', checks);
    }
    checks.withinPerTxCap = true;

    const remainingCap = await this.publicClient.readContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'remainingCap',
      blockNumber,
    });
    if (amount > remainingCap) {
      return makeDecision(invoice, OUTCOME.REJECTED_EXCEEDS_TOTAL_CAP, '发票金额超过 session 剩余总额度', checks);
    }
    checks.withinRemainingCap = true;

    const vaultBalance = await this.publicClient.readContract({
      address: MOCK_TOKEN_ADDRESS,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [POLICY_VAULT_ADDRESS],
      blockNumber,
    });
    if (vaultBalance < amount) {
      return makeDecision(invoice, OUTCOME.REJECTED_INSUFFICIENT_VAULT_BALANCE, 'vault 的 tUSDP 余额不足', checks);
    }
    checks.vaultHasBalance = true;

    if (storedInvoice[3] <= block.timestamp) {
      return makeDecision(invoice, OUTCOME.REJECTED_EXPIRED, '发票 dueTimestamp 不晚于当前链上时间', checks);
    }
    checks.invoiceNotExpired = true;

    return makeDecision(invoice, OUTCOME.APPROVED, '全部链上检查通过，批准支付', checks);
  }

  private async submitAgentTransaction(
    action: AgentTransactionAction,
    decision: Decision,
    send: (wallet: WalletClient, account: Account) => Promise<Hash>,
  ): Promise<SubmittedTransaction> {
    const wallet = this.agentWallet;
    const account = wallet?.account;
    if (!wallet || !account) {
      throw new Error('发送交易前必须配置带 Agent account 的 wallet client');
    }
    await assertChainId(this.publicClient);
    await assertChainId(wallet);
    const hash = await send(wallet, account);
    let receipt: TransactionReceipt;
    try {
      receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    } catch (error) {
      const submittedError = asSubmittedTransactionError(error);
      const pendingRecord: TransactionRecord = {
        action,
        hash,
        explorerUrl: explorerTxUrl(hash),
        status: 'pending',
        blockNumber: null,
      };
      submittedError.submittedTxHash = hash;
      submittedError.submittedTxAction = action;
      submittedError.partialTxs = [pendingRecord];
      console.error(`${action} 交易已广播，等待回执失败：${hash}`);
      try {
        await recordPendingTransaction(decision, action, hash, error);
      } catch (persistenceError) {
        console.error(`recordPendingTransaction 落盘失败：${persistenceError instanceof Error ? persistenceError.message : String(persistenceError)}`);
      }
      throw submittedError;
    }
    if (receipt.status !== 'success') {
      // 已收到 revert 回执，不属于待定交易；保留 hash，但不写 pending 文件。
      const error = new Error(`${action} 交易未成功：${hash}`) as SubmittedTransactionError;
      error.submittedTxHash = hash;
      error.submittedTxAction = action;
      throw error;
    }
    return {
      receipt,
      record: {
        action,
        hash,
        explorerUrl: explorerTxUrl(hash),
        status: 'success',
        blockNumber: receipt.blockNumber.toString(),
      },
    };
  }

  private async assertSessionValid(errorMessage: string): Promise<void> {
    const blockNumber = await this.publicClient.getBlockNumber();
    const session = await this.publicClient.readContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'session',
      blockNumber,
    });
    const block = await this.publicClient.getBlock({ blockNumber });
    if (!session[6] || session[5] || block.timestamp > session[3]) {
      throw new Error(errorMessage);
    }
  }

  private async submitLogDecision(decision: Decision): Promise<SubmittedTransaction> {
    await this.assertSessionValid('session 已失效，logDecision 无法上链');
    return this.submitAgentTransaction('logDecision', decision, (wallet, account) => wallet.writeContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'logDecision',
      args: [decision.invoiceId, decision.decisionHash, decision.outcome],
      account,
      chain: hskTestnet,
    }));
  }

  async executeDecision(decision: Decision, hooks?: ExecutionHooks): Promise<ExecutionResult> {
    assertDecisionHash(decision);
    if (decision.outcome === OUTCOME.REJECTED_SESSION_INVALID) {
      return { receipts: [], txs: [], logStatus: 'skipped' };
    }
    if (decision.outcome !== OUTCOME.APPROVED) {
      return this.logDecisionOnly(decision);
    }

    const simulation = await this.simulatePay({
      invoiceId: decision.invoiceId,
      payee: decision.payee,
      amount: decision.amount,
      dueTimestamp: decision.dueTimestamp,
      description: '',
      payer: zeroAddress,
    });
    if (!simulation.success) {
      throw new Error(`payInvoice 模拟失败：${simulation.revertReason ?? '未知 revert 原因'}`);
    }
    await this.assertSessionValid('session 已失效，取消支付');

    const payment = await this.submitAgentTransaction('payInvoice', decision, (wallet, account) => wallet.writeContract({
      address: POLICY_VAULT_ADDRESS,
      abi: POLICY_VAULT_ABI,
      functionName: 'payInvoice',
      args: [INVOICE_ESCROW_ADDRESS, decision.invoiceId, decision.payee, BigInt(decision.amount)],
      account,
      chain: hskTestnet,
    }));
    try {
      await hooks?.onPayInvoiceSuccess?.(payment.record);
    } catch (error) {
      (error as any).partialTxs = [payment.record];
      throw error;
    }

    try {
      const log = await this.submitLogDecision(decision);
      return {
        receipts: [payment.receipt, log.receipt],
        txs: [payment.record, log.record],
        logStatus: 'logged',
      };
    } catch (error) {
      const pendingLog = pendingTransactionFromError(error);
      return {
        receipts: [payment.receipt],
        txs: pendingLog ? [payment.record, pendingLog] : [payment.record],
        logStatus: 'failed',
        logError: revertReason(error),
      };
    }
  }

  async logDecisionOnly(decision: Decision): Promise<ExecutionResult> {
    assertDecisionHash(decision);
    if (decision.outcome === OUTCOME.APPROVED) {
      throw new Error('批准决策必须先执行 payInvoice，请使用 executeDecision');
    }
    if (decision.outcome === OUTCOME.REJECTED_SESSION_INVALID) {
      return { receipts: [], txs: [], logStatus: 'skipped' };
    }
    try {
      const log = await this.submitLogDecision(decision);
      return { receipts: [log.receipt], txs: [log.record], logStatus: 'logged' };
    } catch (error) {
      const pendingLog = pendingTransactionFromError(error);
      return {
        receipts: [],
        txs: pendingLog ? [pendingLog] : [],
        logStatus: 'failed',
        logError: revertReason(error),
      };
    }
  }

  async simulatePay(invoiceInput: Invoice): Promise<PaySimulation> {
    const invoice = normalizeInvoice(invoiceInput);
    await assertChainId(this.publicClient);
    try {
      await this.publicClient.simulateContract({
        address: POLICY_VAULT_ADDRESS,
        abi: POLICY_VAULT_ABI,
        functionName: 'payInvoice',
        args: [INVOICE_ESCROW_ADDRESS, invoice.invoiceId, invoice.payee, BigInt(invoice.amount)],
        account: this.agentWallet?.account?.address ?? AGENT_ADDRESS,
      });
      return { success: true, revertReason: null };
    } catch (error) {
      return { success: false, revertReason: revertReason(error) };
    }
  }
}
