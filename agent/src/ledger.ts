import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { Decision, TransactionRecord } from './relayer.js';

const LEDGER_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'ledger');
const DECISIONS_FILE = path.join(LEDGER_DIRECTORY, 'decisions.json');
const DECISIONS_LOCK_DIRECTORY = path.join(LEDGER_DIRECTORY, 'decisions.json.lock');

export interface LedgerEntry {
  recordedAt: string;
  decision: Decision;
  txs: TransactionRecord[];
  logStatus: 'logged' | 'failed' | 'skipped';
}

interface PendingPaymentEntry {
  recordedAt: string;
  decision: Decision;
  payTx: TransactionRecord;
  logStatus: 'pending' | 'failed';
  logRecord?: TransactionRecord;
  error?: string;
}

interface PendingTransactionEntry {
  recordedAt: string;
  decision: Decision;
  action: 'payInvoice' | 'logDecision';
  hash: TransactionRecord['hash'];
  status: 'pending';
  error: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as { code?: unknown }).code === code;
}

async function ensureLedgerDirectory(): Promise<void> {
  await mkdir(LEDGER_DIRECTORY, { recursive: true });
}

async function failWithBackup(message: string, cause?: unknown): Promise<never> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${DECISIONS_FILE}.corrupt-${timestamp}`;
  try {
    await copyFile(DECISIONS_FILE, backupPath, constants.COPYFILE_EXCL);
  } catch (backupError) {
    throw new Error(`${message}；损坏文件备份失败：${errorMessage(backupError)}`, { cause });
  }
  throw new Error(`${message}；损坏文件已备份至 ${backupPath}`, { cause });
}

async function readLedger(): Promise<LedgerEntry[]> {
  let content: string;
  try {
    content = await readFile(DECISIONS_FILE, 'utf8');
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) {
      return [];
    }
    return failWithBackup(`读取决策台账失败：${errorMessage(error)}`, error);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    return failWithBackup(`决策台账 JSON 解析失败：${errorMessage(error)}`, error);
  }
  if (!Array.isArray(parsed)) {
    return failWithBackup('决策台账格式错误：JSON 根节点必须是数组');
  }
  return parsed as LedgerEntry[];
}

async function atomicWriteJson(filePath: string, value: unknown): Promise<void> {
  await ensureLedgerDirectory();
  const temporaryPath = path.join(
    LEDGER_DIRECTORY,
    `${path.basename(filePath)}.tmp-${process.pid}-${randomUUID()}`,
  );
  try {
    await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
    await rename(temporaryPath, filePath);
  } finally {
    try {
      await unlink(temporaryPath);
    } catch {
    }
  }
}

async function acquireDecisionLock(): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (true) {
    try {
      await mkdir(DECISIONS_LOCK_DIRECTORY);
      return;
    } catch (error) {
      if (!hasErrorCode(error, 'EEXIST')) {
        throw error;
      }
      try {
        const lockStats = await stat(DECISIONS_LOCK_DIRECTORY);
        if (Date.now() - lockStats.mtimeMs > 30_000) {
          await rmdir(DECISIONS_LOCK_DIRECTORY);
          continue;
        }
      } catch (lockError) {
        if (hasErrorCode(lockError, 'ENOENT')) {
          continue;
        }
        throw lockError;
      }
      if (Date.now() >= deadline) {
        throw new Error('获取决策台账锁超时（10 秒），拒绝覆写 decisions.json');
      }
      await delay(100);
    }
  }
}

function assertBytes32(value: string, fieldName: string): void {
  if (!/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`${fieldName} 必须是 bytes32 hex`);
  }
}

function resolveLedgerFile(fileName: string): string {
  const filePath = path.resolve(LEDGER_DIRECTORY, fileName);
  if (!filePath.startsWith(`${LEDGER_DIRECTORY}${path.sep}`)) {
    throw new Error('台账文件路径越界');
  }
  return filePath;
}

function pendingPaymentFilePath(invoiceId: string): string {
  assertBytes32(invoiceId, 'invoiceId');
  return resolveLedgerFile(`pending-${invoiceId}.json`);
}

export async function appendDecision(
  decision: Decision,
  txs: TransactionRecord[],
  logStatus: LedgerEntry['logStatus'],
): Promise<void> {
  await ensureLedgerDirectory();
  await acquireDecisionLock();
  try {
    const entries = await readLedger();
    entries.push({
      recordedAt: new Date().toISOString(),
      decision,
      txs,
      logStatus,
    });
    await atomicWriteJson(DECISIONS_FILE, entries);
  } finally {
    await rmdir(DECISIONS_LOCK_DIRECTORY);
  }
}

export async function writeDecisionFile(
  decision: Decision,
  txs: TransactionRecord[],
  logStatus: LedgerEntry['logStatus'],
): Promise<string> {
  assertBytes32(decision.invoiceId, 'invoiceId');
  assertBytes32(decision.decisionHash, 'decisionHash');
  const timestamp = decision.decidedAt.replace(/[:.]/g, '-');
  const fileName = `${decision.invoiceId}-${decision.decisionHash.slice(2, 14)}-${timestamp}.json`;
  const filePath = resolveLedgerFile(fileName);
  await ensureLedgerDirectory();
  const entry: LedgerEntry = {
    recordedAt: new Date().toISOString(),
    decision,
    txs,
    logStatus,
  };
  await writeFile(filePath, `${JSON.stringify(entry, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  return filePath;
}

export async function recordPendingPayment(decision: Decision, payRecord: TransactionRecord): Promise<void> {
  const filePath = pendingPaymentFilePath(decision.invoiceId);
  const entry: PendingPaymentEntry = {
    recordedAt: new Date().toISOString(),
    decision,
    payTx: payRecord,
    logStatus: 'pending',
  };
  await atomicWriteJson(filePath, entry);
}

export async function recordPendingTransaction(
  decision: Decision,
  action: 'payInvoice' | 'logDecision',
  hash: TransactionRecord['hash'],
  error: unknown,
): Promise<void> {
  assertBytes32(decision.invoiceId, 'invoiceId');
  assertBytes32(hash, 'hash');
  // 与 recordPendingPayment 的 pending-<invoiceId>.json 分文件保存，避免互相覆盖。
  const filePath = resolveLedgerFile(`pending-${decision.invoiceId}-${action}.json`);
  const entry: PendingTransactionEntry = {
    recordedAt: new Date().toISOString(),
    decision,
    action,
    hash,
    status: 'pending',
    error: errorMessage(error),
  };
  await atomicWriteJson(filePath, entry);
}

export async function resolvePendingPayment(
  invoiceId: Decision['invoiceId'],
  outcome: 'logged' | 'failed',
  logRecord?: TransactionRecord,
  error?: string,
): Promise<void> {
  const filePath = pendingPaymentFilePath(invoiceId);
  if (outcome === 'logged') {
    await unlink(filePath);
    return;
  }
  const pending = JSON.parse(await readFile(filePath, 'utf8')) as PendingPaymentEntry;
  await atomicWriteJson(filePath, {
    ...pending,
    logStatus: 'failed',
    ...(logRecord === undefined ? {} : { logRecord }),
    ...(error === undefined ? {} : { error }),
  });
}
