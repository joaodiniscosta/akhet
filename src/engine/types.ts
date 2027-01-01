// The words the engine uses. Everything that crosses from one file to another is described here.
import type { Address, Hex } from 'viem';

export type { Address, Hex };

/**
 * The answer to one simulated call. "The contract said no" and "nobody could answer" are different things,
 * and the types keep them apart: only a contract can revert, and an unknown is never shown as a closed exit.
 */
export type Reply =
  | { status: 'ok'; data: Hex; received?: bigint }
  | { status: 'revert'; data: Hex; message?: string; received?: bigint }
  | { status: 'unknown'; data?: Hex; message?: string; received?: bigint };

/** Values to pretend are in a contract's storage: address, then slot, then value. */
export type State = Record<Address, Record<Hex, Hex>>;

/** One call to simulate, from any address, with nothing signed or sent. */
export interface Call {
  to: Address;
  data: Hex;
  from?: Address;
  /** Code to pretend is at `to`. */
  code?: Hex;
  state?: State;
  /** The most gas it may use, and what the sender would pay for it. The money for that is pretended too. */
  gas?: Hex;
  gasPrice?: Hex;
  /** Many questions in one. Out of gas means that one of them burns it, so they're asked in halves, not to another node. */
  many?: boolean;
  /** Turns the node's reply into the real one. Null means that the node didn't do what it was asked. */
  read?: (reply: Reply) => Reply | null;
}

export type Read = Pick<Call, 'to' | 'data'>;

export interface Node {
  url: string;
  /** How many calls it takes per request. */
  batch: number;
}

export interface Answers {
  replies: Reply[];
  /** The node that gave each reply. */
  nodes: string[];
}

export interface Rpc {
  /** A block a couple behind the tip, so that every node already has it. */
  block(): Promise<number>;
  /** When a block was made, in seconds. */
  time(block: number): Promise<number>;
  /** The code at an address: none for a plain account. Throws if two nodes disagree about it. */
  code(address: Address, block: number): Promise<Hex>;
  /** Tries each node in turn, for as long as there are calls that nobody answered. */
  call(calls: Call[], block: number): Promise<Answers>;
  /** Asks nodes other than these the same questions. Returns null if no other node can answer. */
  second(calls: Call[], block: number, not: string[]): Promise<Answers | null>;
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export interface Options {
  fetch?: Fetcher;
  /** Milliseconds before a request is given up. */
  timeout?: number;
  /** Milliseconds before the second try. It doubles each time. */
  pause?: number;
  tries?: number;
  /** Requests to one node at the same time. */
  lanes?: number;
  /** Marks a call that a node keeps refusing as unknown, and goes on. */
  loose?: boolean;
  /** How many pages of tokens to ask the index for. */
  pages?: number;
}

export interface Factory {
  at: Address;
  ask: 'isVaultV2' | 'isMetaMorpho' | 'isProxy';
  maker: string;
}

/** A factory that only says what it made as a list. It can be read whole, so its vaults are found without the index. */
export interface Maker {
  at: Address;
  maker: string;
}

export interface Chain {
  id: number;
  slug: string;
  name: string;
  nodes: Node[];
  index: string;
  explorer: string;
  oracle: Address;
  /** The oracle of Aave's version 2, which gives prices in ether, and the token that stands for ether. */
  older?: { oracle: Address; ether: Address };
  /** The main Aave market. */
  main: Address;
  /** Each factory can say whether it made a vault. That can't be faked by the vault itself. */
  factories: Factory[];
  lists: Maker[];
  /** Single vaults that no factory made, by address in lower case, and who runs them. */
  vaults: Record<Address, string>;
  /** Markets that work like Aave's, by address in lower case. */
  pools: Record<Address, string>;
  /** Compound's markets, one for each asset that it lends, by address in lower case. */
  comets: Record<Address, string>;
  /** The places to deposit in Aave's version 4, by address in lower case. Each one has several reserves. */
  spokes: Record<Address, string>;
}

/** An asset of a market, with the token that people get for depositing it. */
export interface Reserve {
  pool: Address;
  asset: Address;
  receipt: Address;
  /** Whether the market has stopped withdrawals of this asset. Only version 3 says so here. */
  paused: boolean;
}

export interface Unit {
  decimals: number;
  symbol: string;
}

interface Deposit {
  chain: number;
  token: Address;
  balance: bigint;
  decimals: number;
  name: string;
  symbol: string;
  title: string;
  /** The asset that comes out, and how much of it the deposit is said to be worth. */
  asset: Address;
  unit: Unit;
  value: bigint;
  /** Whether a factory or a market on the list vouches for the contract. */
  known: boolean;
  maker: string | null;
  /** Dollars for one unit of the asset. Null when nobody has a price. */
  price: number | null;
  /** What to pretend, for a deposit that doesn't exist. */
  state?: State;
}

/** Shares in a standard vault. */
export interface VaultPosition extends Deposit {
  kind: 'vault';
  /** Whether the vault has a second way out, for a penalty. */
  forced: boolean;
}

/**
 * How a market keeps its deposits. Aave gave out a receipt token for each until version 4. Since then, and in Compound
 * from the start, they're only written down in the contract, which is then both `token` and `pool`.
 */
export type Style = 'aave' | 'compound' | 'spoke';

/** A deposit in a lending market. */
export interface MarketPosition extends Deposit {
  kind: 'market';
  /** Without one, it works like Aave's first three versions. */
  style?: Style;
  /** Which of the deposits that one contract can keep for somebody: a reserve's number, or an asset left as cover. */
  part?: string;
  pool: Address;
  /** What the market holds of the asset right now. */
  cash?: bigint;
}

export type Position = VaultPosition | MarketPosition;

export type RefusalKind = 'cash' | 'debt' | 'paused' | 'gate' | 'wait' | 'shortfall' | 'silent' | 'other';

/** Why a contract said no. `said` is quoted to the person; `kind` picks the explanation. */
export interface Refusal {
  kind: RefusalKind;
  said: string;
}

/** The second way out: what arrives, what it costs, and the calls that somebody would send. */
export interface ForcedExit {
  receive: bigint;
  cost: bigint;
  markets: number;
  calls: Hex[];
  /** Null when no other node could check. */
  confirmed: true | null;
  checked: number;
}

/** What came of trying to leave. */
export type Result =
  | {
      verdict: 'open' | 'partial' | 'shut';
      block: number;
      /** How many calls were simulated. */
      checked: number;
      /** The most that can leave, in shares, as a part of the deposit, and in what arrives. */
      out: bigint;
      share: number;
      receive: bigint;
      confirmed: boolean | null;
      refusal: Refusal | null;
      forced: ForcedExit | null;
    }
  | {
      verdict: 'unknown';
      /**
       * The node failed, the contract paid nothing, two nodes disagree, the contract answers a plain account
       * differently from the probe, or the exit takes more gas than a transaction can have.
       */
      why: 'node' | 'answer' | 'disagree' | 'code' | 'gas';
      block: number;
      checked?: number;
      out?: bigint;
      share?: number;
      receive?: bigint;
      confirmed?: boolean | null;
    };
