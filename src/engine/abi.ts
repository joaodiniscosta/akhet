import { decodeFunctionResult, encodeFunctionData, parseAbi } from 'viem';
import type {
  Abi,
  AbiStateMutability,
  Address,
  ContractFunctionArgs,
  ContractFunctionName,
  DecodeFunctionResultParameters,
  DecodeFunctionResultReturnType,
  EncodeFunctionDataParameters,
  Hex,
} from 'viem';

export const abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function asset() view returns (address)',
  'function convertToAssets(uint256) view returns (uint256)',
  'function maxRedeem(address) view returns (uint256)',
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
  'function allTokens() view returns (address[])',
  'function totalAssets() view returns (uint256)',
  'function convertToShares(uint256) view returns (uint256)',
  'function getProxyListLength() view returns (uint256)',
  'function getProxyListSlice(uint256 start, uint256 end) view returns (address[])',
  'function leave(address target, bytes exit, address asset) returns (bytes32 mark, uint256 outcome, uint256 received, bytes said)',
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3(Call3[] calls) payable returns (Result[] returnData)',
]);

/** What a function of an ABI is called with, and what it answers. */
export type Args<A extends Abi, N extends ContractFunctionName<A>> = ContractFunctionArgs<A, AbiStateMutability, N>;
export type Returned<A extends Abi, N extends ContractFunctionName<A>> = DecodeFunctionResultReturnType<A, N>;

/** The two directions of an ABI. The names, arguments and answers are checked against the ABI itself. */
export function coder<const A extends Abi>(abi: A) {
  return {
    abi,
    encode: <N extends ContractFunctionName<A>>(functionName: N, args?: Args<A, N>): Hex =>
      encodeFunctionData({ abi, functionName, args: args ?? [] } as EncodeFunctionDataParameters),

    /** Decodes a result, or returns undefined if the contract answered with something else. */
    decode<N extends ContractFunctionName<A>>(functionName: N, data: Hex | undefined): Returned<A, N> | undefined {
      if (!data || data === '0x') return undefined;
      try {
        return decodeFunctionResult({ abi, functionName, data } as DecodeFunctionResultParameters) as Returned<A, N>;
      } catch {
        return undefined;
      }
    },
  };
}

export const { encode, decode } = coder(abi);

/** Addresses are compared in lower case: the same one can be written in several ways. */
export const lower = (address: Address) => address.toLowerCase() as Address;
