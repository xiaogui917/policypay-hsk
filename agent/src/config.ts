import { defineChain, type Address, type Hash } from 'viem';

export const HSK_TESTNET_CHAIN_ID = 133;
export const HSK_TESTNET_RPC_URL = 'https://testnet.hsk.xyz';
export const HSK_TESTNET_EXPLORER_URL = 'https://testnet-explorer.hskchain.net';

export const hskTestnet = defineChain({
  id: HSK_TESTNET_CHAIN_ID,
  name: 'HSK Chain Testnet',
  nativeCurrency: {
    name: 'HSK',
    symbol: 'HSK',
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: [HSK_TESTNET_RPC_URL],
    },
  },
  blockExplorers: {
    default: {
      name: 'HSK Chain Testnet Explorer',
      url: HSK_TESTNET_EXPLORER_URL,
    },
  },
  testnet: true,
});

export const MOCK_TOKEN_ADDRESS: Address = '0x87F0eBf4FC10AD8e69726900c97032456104751B';
export const POLICY_VAULT_ADDRESS: Address = '0xAB389cFBe54d29d1975f21376A58f19Fb7BbD35D';
export const INVOICE_ESCROW_ADDRESS: Address = '0x8B1b6B427d4164e6e206022878ac5bA27B289C11';
export const PAYER_ADDRESS: Address = '0x4a29a76EC4D23E00A434451b651C18a21C54fD2D';
export const AGENT_ADDRESS: Address = '0xc3C60C65C2D67914b16B37898eC794fdE70a0d81';
export const PAYEE_ADDRESS: Address = '0xA343C258a52b210EaEf695C77c3493B6563746a9';
export const ATTACKER_ADDRESS: Address = '0xF92521798930054B99E425CF8A581A05cE80D244';
export const TOKEN_DECIMALS = 6;

export const POLICY_VAULT_ABI = [
  {
    type: 'function',
    name: 'createSession',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'agentSigner', type: 'address' },
      { name: 'totalCap', type: 'uint256' },
      { name: 'perTxCap', type: 'uint256' },
      { name: 'expiry', type: 'uint256' },
      { name: 'payees', type: 'address[]' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'revokeSession',
    stateMutability: 'nonpayable',
    inputs: [],
    outputs: [],
  },
  {
    type: 'function',
    name: 'payInvoice',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'escrow', type: 'address' },
      { name: 'invoiceId', type: 'bytes32' },
      { name: 'payee', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'logDecision',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'invoiceId', type: 'bytes32' },
      { name: 'decisionHash', type: 'bytes32' },
      { name: 'outcome', type: 'uint8' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'session',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      { name: 'agentSigner', type: 'address' },
      { name: 'totalCap', type: 'uint256' },
      { name: 'perTxCap', type: 'uint256' },
      { name: 'expiry', type: 'uint256' },
      { name: 'spent', type: 'uint256' },
      { name: 'revoked', type: 'bool' },
      { name: 'active', type: 'bool' },
    ],
  },
  {
    type: 'function',
    name: 'remainingCap',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'isPayeeAllowed',
    stateMutability: 'view',
    inputs: [{ name: 'payee', type: 'address' }],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function',
    name: 'escrow',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function',
    name: 'token',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
  },
  { type: 'error', name: 'ZeroAddress', inputs: [] },
  { type: 'error', name: 'ZeroAmount', inputs: [] },
  { type: 'error', name: 'SessionExists', inputs: [] },
  { type: 'error', name: 'NoActiveSession', inputs: [] },
  { type: 'error', name: 'SessionExpired', inputs: [] },
  { type: 'error', name: 'SessionIsRevoked', inputs: [] },
  { type: 'error', name: 'NotAgent', inputs: [] },
  { type: 'error', name: 'NotPayee', inputs: [] },
  { type: 'error', name: 'ExceedsPerTxCap', inputs: [] },
  { type: 'error', name: 'ExceedsTotalCap', inputs: [] },
  { type: 'error', name: 'NotEscrow', inputs: [] },
  { type: 'error', name: 'EscrowAlreadySet', inputs: [] },
  { type: 'error', name: 'InsufficientBalance', inputs: [] },
  { type: 'error', name: 'CannotRescueVaultToken', inputs: [] },
  { type: 'error', name: 'OwnershipRenounceDisabled', inputs: [] },
] as const;

export const INVOICE_ESCROW_ABI = [
  {
    type: 'function',
    name: 'createInvoice',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'invoiceId', type: 'bytes32' },
      { name: 'payee', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'dueTimestamp', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'confirmDelivery',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'invoiceId', type: 'bytes32' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'raiseDispute',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'invoiceId', type: 'bytes32' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'resolveDispute',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'invoiceId', type: 'bytes32' },
      { name: 'releaseToPayee', type: 'bool' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'invoices',
    stateMutability: 'view',
    inputs: [{ name: 'invoiceId', type: 'bytes32' }],
    outputs: [
      { name: 'invoiceId', type: 'bytes32' },
      { name: 'payee', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'dueTimestamp', type: 'uint256' },
      { name: 'fundedAt', type: 'uint256' },
      { name: 'challengeDeadline', type: 'uint256' },
      { name: 'status', type: 'uint8' },
    ],
  },
  { type: 'error', name: 'ZeroAddress', inputs: [] },
  { type: 'error', name: 'ZeroAmount', inputs: [] },
  { type: 'error', name: 'InvoiceExists', inputs: [] },
  { type: 'error', name: 'InvoiceNotFound', inputs: [] },
  { type: 'error', name: 'InvoiceExpired', inputs: [] },
  { type: 'error', name: 'NotVault', inputs: [] },
  { type: 'error', name: 'NotPayer', inputs: [] },
  { type: 'error', name: 'WrongState', inputs: [] },
  { type: 'error', name: 'PayeeMismatch', inputs: [] },
  { type: 'error', name: 'AmountMismatch', inputs: [] },
  { type: 'error', name: 'ChallengeNotEnded', inputs: [] },
  { type: 'error', name: 'NotDue', inputs: [] },
] as const;

export const OWNABLE_ERRORS_ABI = [
  {
    type: 'error',
    name: 'OwnableUnauthorizedAccount',
    inputs: [{ name: 'account', type: 'address' }],
  },
  {
    type: 'error',
    name: 'OwnableInvalidOwner',
    inputs: [{ name: 'owner', type: 'address' }],
  },
] as const;

export const ERC20_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

export const ERC20_ERRORS_ABI = [
  {
    type: 'error',
    name: 'ERC20InsufficientBalance',
    inputs: [
      { name: 'sender', type: 'address' },
      { name: 'balance', type: 'uint256' },
      { name: 'needed', type: 'uint256' },
    ],
  },
  {
    type: 'error',
    name: 'ERC20InvalidSender',
    inputs: [{ name: 'sender', type: 'address' }],
  },
  {
    type: 'error',
    name: 'ERC20InvalidReceiver',
    inputs: [{ name: 'receiver', type: 'address' }],
  },
  {
    type: 'error',
    name: 'ERC20InsufficientAllowance',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'allowance', type: 'uint256' },
      { name: 'needed', type: 'uint256' },
    ],
  },
  {
    type: 'error',
    name: 'ERC20InvalidApprover',
    inputs: [{ name: 'approver', type: 'address' }],
  },
  {
    type: 'error',
    name: 'ERC20InvalidSpender',
    inputs: [{ name: 'spender', type: 'address' }],
  },
  {
    type: 'error',
    name: 'SafeERC20FailedOperation',
    inputs: [{ name: 'token', type: 'address' }],
  },
  { type: 'error', name: 'ReentrancyGuardReentrantCall', inputs: [] },
] as const;

export const OUTCOME = {
  APPROVED: 0,
  REJECTED_EXCEEDS_PER_TX_CAP: 1,
  REJECTED_EXCEEDS_TOTAL_CAP: 2,
  REJECTED_NOT_PAYEE: 3,
  REJECTED_DUPLICATE: 4,
  REJECTED_EXPIRED: 5,
  REJECTED_INSUFFICIENT_VAULT_BALANCE: 6,
  REJECTED_SESSION_INVALID: 7,
  REJECTED_INVOICE_NOT_FOUND: 8,
} as const;

export type Outcome = (typeof OUTCOME)[keyof typeof OUTCOME];

export const OUTCOME_EXPLANATIONS: Record<Outcome, string> = {
  0: 'APPROVED：批准支付',
  1: 'REJECTED_EXCEEDS_PER_TX_CAP：超单笔上限',
  2: 'REJECTED_EXCEEDS_TOTAL_CAP：超总额度',
  3: 'REJECTED_NOT_PAYEE：收款人不在白名单',
  4: 'REJECTED_DUPLICATE：发票已处理过或重复提交',
  5: 'REJECTED_EXPIRED：发票已过期',
  6: 'REJECTED_INSUFFICIENT_VAULT_BALANCE：vault 余额不足',
  7: 'REJECTED_SESSION_INVALID：session 不存在、已撤销、已过期或未激活，仅链下记录',
  8: 'REJECTED_INVOICE_NOT_FOUND：链上无此发票',
};

export function explorerTxUrl(hash: Hash): string {
  return `${HSK_TESTNET_EXPLORER_URL}/tx/${hash}`;
}

type ChainIdClient = {
  getChainId: () => Promise<number>;
};

export async function assertChainId(client: ChainIdClient): Promise<void> {
  const chainId = await client.getChainId();
  if (chainId !== HSK_TESTNET_CHAIN_ID) {
    // 主网 Chain ID 177 禁止；任何非 133 网络都拒绝执行。
    throw new Error(`链 ID 校验失败：期望 133，实际 ${chainId}；主网 177 禁止`);
  }
}
