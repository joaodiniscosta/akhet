import { parseAbi, encodeFunctionData, decodeFunctionResult } from 'viem';

export const abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function asset() view returns (address)',
  'function convertToAssets(uint256) view returns (uint256)',
  'function redeem(uint256 shares, address receiver, address owner) returns (uint256)',
  'function getReservesList() view returns (address[])',
  'function getReserveData(address) view returns (uint256[10])', // the first ten words, whatever the version
  'function UNDERLYING_ASSET_ADDRESS() view returns (address)',
  'function POOL() view returns (address)',
  'function withdraw(address asset, uint256 amount, address to) returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function getAssetPrice(address) view returns (uint256)',
  'function isMetaMorpho(address) view returns (bool)',
  'function isVaultV2(address) view returns (bool)',
  'function isProxy(address) view returns (bool)',
  'function leave(address target, bytes exit, address asset) returns (bytes32 mark, uint256 outcome, uint256 received, bytes said)',
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3(Call3[] calls) payable returns (Result[] returnData)',
]);

export const encode = (functionName, args = []) => encodeFunctionData({ abi, functionName, args });

/** Decodes a result, or returns undefined if the contract answered with something else. */
export function decode(functionName, data) {
  if (!data || data === '0x') return undefined;
  try {
    return decodeFunctionResult({ abi, functionName, data });
  } catch {
    return undefined;
  }
}
