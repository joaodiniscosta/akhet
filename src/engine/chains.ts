import type { Address, Chain } from './types.ts';

// Public nodes, free and open to browsers. `batch` is how many calls each one takes per request.
export const CHAINS: Record<1 | 8453, Chain> = {
  1: {
    id: 1,
    slug: 'ethereum',
    name: 'Ethereum',
    nodes: [
      { url: 'https://ethereum-rpc.publicnode.com', batch: 20 },
      { url: 'https://eth.drpc.org', batch: 1 },
      { url: 'https://mainnet.gateway.tenderly.co', batch: 1 },
    ],
    index: 'https://eth.blockscout.com',
    explorer: 'https://etherscan.io',
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    older: {
      oracle: '0xA50ba011c48153De246E5192C8f9258A2ba79Ca9',
      ether: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    },
    main: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
    factories: [
      { at: '0xA1D94F746dEfa1928926b84fB2596c06926C0405', ask: 'isVaultV2', maker: 'Morpho' },
      { at: '0x1897A8997241C1cD4bD0698647e4EB7213535c24', ask: 'isMetaMorpho', maker: 'Morpho' },
      { at: '0xA9c3D3a366466Fa809d1Ae982Fb2c46E5fC41101', ask: 'isMetaMorpho', maker: 'Morpho' },
      { at: '0x29a56a1b8214D9Cf7c5561811750D5cBDb45CC8e', ask: 'isProxy', maker: 'Euler' },
    ],
    vaults: {
      '0xa3931d71877c0e7a3148cb7eb4463524fec27fbd': 'Sky', // sUSDS
      '0x83f20f44975d03b1b09e64809b757c47f942beea': 'Sky', // sDAI
      '0x9d39a5de30e57443bff2a8307a4256c8797a3497': 'Ethena', // sUSDe
    },
    pools: {
      '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2': 'Aave V3',
      '0x4e033931ad43597d96d6bcc25c280717730b58b1': 'Aave V3 Prime',
      '0x0aa97c284e98396202b6a04024f5e2c65026f3c0': 'Aave V3 EtherFi',
      '0xae05cd22df81871bc7cc2a04becfb516bfe332c8': 'Aave V3 Horizon',
      '0x7d2768de32b0b80b7a3454c06bdac94a69ddc7a9': 'Aave V2',
      '0x7937d4799803fbbe595ed57278bc4ca21f3bffcb': 'Aave V2 AMM',
      '0xc13e21b648a5ee794902342038ff3adab66be987': 'SparkLend',
    },
  },
  8453: {
    id: 8453,
    slug: 'base',
    name: 'Base',
    nodes: [
      { url: 'https://base-rpc.publicnode.com', batch: 20 },
      { url: 'https://mainnet.base.org', batch: 5 },
      { url: 'https://base.drpc.org', batch: 1 },
    ],
    index: 'https://base.blockscout.com',
    explorer: 'https://basescan.org',
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    main: '0xa238dd80c259a72e81d7e4664a9801593f98d1c5',
    factories: [
      { at: '0x4501125508079A99ebBebCE205DeC9593C2b5857', ask: 'isVaultV2', maker: 'Morpho' },
      { at: '0xFf62A7c278C62eD665133147129245053Bbf5918', ask: 'isMetaMorpho', maker: 'Morpho' },
      { at: '0x7F321498A801A191a93C840750ed637149dDf8D0', ask: 'isProxy', maker: 'Euler' },
    ],
    vaults: {},
    pools: { '0xa238dd80c259a72e81d7e4664a9801593f98d1c5': 'Aave V3' },
  },
};
export const MULTICALL: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';
