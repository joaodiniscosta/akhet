import { decodeErrorResult, encodeErrorResult, parseAbi, toFunctionSelector } from 'viem';
import type { Hex, Refusal, RefusalKind } from './types.ts';

const KNOWN: Partial<Record<RefusalKind, string[]>> = {
  cash: [
    'NotEnoughLiquidity()',
    'InsufficientLiquidity()',
    'InsufficientLiquidity(uint256)',
    'TransferReverted()',
    'E_InsufficientCash()',
  ],
  debt: [
    'HealthFactorLowerThanLiquidationThreshold()',
    'HealthFactorBelowThreshold()',
    'NotCollateralized()',
    'LtvValidationFailed()',
    'E_AccountLiquidity()',
  ],
  paused: [
    'ReservePaused()',
    'SpokeHalted()',
    'SpokeNotActive()',
    'EnforcedPause()',
    'Paused()',
    'E_OperationDisabled()',
  ],
  gate: ['CannotReceiveAssets()', 'CannotSendShares()', 'CannotReceiveShares()', 'CannotSendAssets()'],
  wait: [
    'OperationNotAllowed()',
    'ERC4626ExceededMaxRedeem(address,uint256,uint256)',
    'ERC4626ExceededMaxWithdraw(address,uint256,uint256)',
  ],
};
const BY_SELECTOR = new Map<string, Readonly<Refusal>>(
  Object.entries(KNOWN).flatMap(([kind, list]) =>
    list.map((sig) => [toFunctionSelector(sig), { kind: kind as RefusalKind, said: sig.split('(')[0] }] as const),
  ),
);
// Older Aave markets answer with a number.
const AAVE: Record<string, RefusalKind> = { 27: 'paused', 29: 'paused', 35: 'debt', 57: 'debt' };
const FLUID_CASH = encodeErrorResult({ abi: parseAbi(['error FluidLiteVaultError(uint256)']), args: [20005n] });
const plain = parseAbi(['error Error(string)', 'error Panic(uint256)']);

/** Reads the contract's own refusal. `said` is quoted to the person; `kind` picks the explanation. */
export function readRefusal(data: Hex | undefined): Refusal {
  if (!data || data.length < 10) return { kind: 'silent', said: '' };
  const known = BY_SELECTOR.get(data.slice(0, 10).toLowerCase());
  if (known) return { ...known }; // a copy: whoever asked may change it
  // Fluid's vaults give numbers. This one is what fLiteUSD says to any amount above the cash it can reach.
  if (data.toLowerCase() === FLUID_CASH) return { kind: 'cash', said: 'error 20005' };
  try {
    const { errorName, args } = decodeErrorResult({ abi: plain, data });
    if (errorName === 'Panic') return { kind: Number(args[0]) === 0x11 ? 'shortfall' : 'silent', said: '' };
    const said = String(args[0])
      .replace(/[\p{C}]/gu, '')
      .slice(0, 80);
    if (AAVE[said]) return { kind: AAVE[said], said: `error ${said}` };
    if (/insufficient liquidity|not enough (cash|liquidity)|insufficient (cash|funds|idle)/i.test(said))
      return { kind: 'cash', said };
    if (/pause/i.test(said)) return { kind: 'paused', said };
    if (/cooldown|epoch|queue|locked|wait/i.test(said)) return { kind: 'wait', said };
    return { kind: 'other', said };
  } catch {
    return { kind: 'other', said: `error ${data.slice(0, 10)}` };
  }
}
