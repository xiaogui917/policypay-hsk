import { getAddress, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

export function loadAccount(environmentName: 'AGENT_PRIVATE_KEY' | 'PAYER_PRIVATE_KEY', expectedAddress: Address) {
  const secret = process.env[environmentName];
  if (!secret) {
    throw new Error(`缺少环境变量 ${environmentName}`);
  }
  const normalized = secret.startsWith('0x') ? secret : `0x${secret}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new Error(`${environmentName} 格式无效`);
  }
  const account = privateKeyToAccount(normalized as Hex);
  if (getAddress(account.address) !== getAddress(expectedAddress)) {
    throw new Error(`${environmentName} 与指定角色地址不匹配`);
  }
  return account;
}
