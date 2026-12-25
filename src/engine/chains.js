// Public nodes, free and open to browsers. `batch` is how many calls each one takes per request.
export const CHAINS = {
  1: {
    id: 1, name: 'Ethereum',
    nodes: [
      { url: 'https://ethereum-rpc.publicnode.com', batch: 20 },
      { url: 'https://eth.drpc.org', batch: 1 },
      { url: 'https://1rpc.io/eth', batch: 1 },
    ],
    index: 'https://eth.blockscout.com',
    explorer: 'https://etherscan.io',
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
    id: 8453, name: 'Base',
    nodes: [
      { url: 'https://base-rpc.publicnode.com', batch: 20 },
      { url: 'https://mainnet.base.org', batch: 5 },
      { url: 'https://base.drpc.org', batch: 1 },
    ],
    index: 'https://base.blockscout.com',
    explorer: 'https://basescan.org',
    pools: { '0xa238dd80c259a72e81d7e4664a9801593f98d1c5': 'Aave V3' },
  },
};
export const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
